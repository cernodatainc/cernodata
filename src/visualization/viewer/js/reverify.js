/**
 * src/visualization/viewer/js/reverify.js
 *
 * Tracks DOM edits in the visual viewer, identifies which active evaluation
 * tests are affected by those edits, and re-runs them via /api/verify_layers.
 */

const VIEWER_LAYER_ORDER = ["symbols", "diacritics", "structure", "tables", "geometry"];

const VIEWER_LAYER_META = {
    symbols: {
        level: 1,
        short_name: "Symbols",
        dom_edit_triggers: ["text_edit", "node_add", "node_delete", "node_split", "merge"],
    },
    diacritics: {
        level: 2,
        short_name: "Diacritics",
        dom_edit_triggers: ["text_edit", "node_add", "node_delete", "node_split", "merge"],
    },
    structure: {
        level: 3,
        short_name: "Structure",
        dom_edit_triggers: ["type_change", "reorder", "text_edit", "node_add", "node_delete", "merge"],
    },
    tables: {
        level: 4,
        short_name: "Tables",
        dom_edit_triggers: ["table_edit", "type_change", "node_delete"],
    },
    geometry: {
        level: 5,
        short_name: "Geometry",
        dom_edit_triggers: ["bbox_edit", "decollide", "node_add", "node_delete", "merge"],
    },
};

const DOM_ACTION_TO_EDIT_KIND = {
    change_type: "type_change",
    type_change: "type_change",
    delete_node: "node_delete",
    node_delete: "node_delete",
    reorder_node: "reorder",
    reorder: "reorder",
    table_edit: "table_edit",
    reparse_table: "table_edit",
    decollide: "bbox_edit",
    move_box: "bbox_edit",
    resize_box: "bbox_edit",
    bbox_edit: "bbox_edit",
    add_section: "node_add",
    add_node: "node_add",
    node_add: "node_add",
    split: "node_split",
    split_node: "node_split",
    node_split: "node_split",
    merge: "merge",
    merge_nodes: "merge",
    text_edit: "text_edit",
};

const pendingDomEditKinds = new Set();

/**
 * Returns the canonical active verification layer list for the current run.
 *
 * @returns {Array<string>} Active verification layer IDs.
 */
function getActiveViewerVerificationLayers() {
    if (typeof decisionData === "object" && decisionData && Array.isArray(decisionData.selected_layers)) {
        return [...decisionData.selected_layers];
    }
    if (typeof window !== "undefined" && window.VIEWER_DATA && Array.isArray(window.VIEWER_DATA.verificationLayers)) {
        return [...window.VIEWER_DATA.verificationLayers];
    }
    if (typeof planData === "object" && planData && Array.isArray(planData.verification_layers)) {
        return [...planData.verification_layers];
    }
    return [...VIEWER_LAYER_ORDER];
}

/**
 * Records a DOM edit action kind as pending test re-evaluation.
 *
 * @param {string} actionOrKind - Action name from history.js or canonical edit kind.
 */
function markDomEdited(actionOrKind) {
    const raw = String(actionOrKind || "").trim().toLowerCase();
    const mapped = DOM_ACTION_TO_EDIT_KIND[raw] || raw;
    if (!mapped) return;
    pendingDomEditKinds.add(mapped);
    updateRerunTestsButtonState();
}

/**
 * Clears all pending DOM edit flags and resets button state.
 */
function clearPendingDomEdits() {
    pendingDomEditKinds.clear();
    updateRerunTestsButtonState();
}

/**
 * Returns true if the user has performed DOM edits since the last test evaluation.
 *
 * @returns {boolean} True when pending DOM edits exist.
 */
function hasPendingDomEdits() {
    return pendingDomEditKinds.size > 0;
}

/**
 * Computes which active verification layers are relevant to pending DOM edits.
 *
 * @returns {Array<string>} Subset of active layers triggered by pending edits.
 */
function getAffectedLayersForPendingEdits() {
    const active = getActiveViewerVerificationLayers();
    if (pendingDomEditKinds.size === 0) {
        return active;
    }
    return active.filter(lyr => {
        const meta = VIEWER_LAYER_META[lyr];
        if (!meta || !Array.isArray(meta.dom_edit_triggers)) return true;
        return meta.dom_edit_triggers.some(trig => pendingDomEditKinds.has(trig));
    });
}

/**
 * Synchronizes #btnRerunTests label, badge class, and tooltip with pending DOM edits.
 */
function updateRerunTestsButtonState() {
    const btn = document.getElementById("btnRerunTests");
    if (!btn) return;
    const hasPending = hasPendingDomEdits();
    btn.classList.toggle("has-pending-edits", hasPending);
    if (hasPending) {
        const affected = getAffectedLayersForPendingEdits();
        const names = affected.map(lyr => (VIEWER_LAYER_META[lyr] && VIEWER_LAYER_META[lyr].short_name) || lyr);
        btn.textContent = `Re-run tests (${affected.length})`;
        btn.title = names.length > 0
            ? `DOM edits detected. Re-run relevant tests: ${names.join(", ")}`
            : "DOM edits detected. Click to re-run active evaluation tests";
    } else {
        btn.textContent = "Re-run tests";
        btn.title = "Re-run active evaluation tests on the current DOM";
    }
}

/**
 * Applies server re-verification response to viewer state, caches, and parent hub.
 *
 * @param {Object} data - Server response containing decision, violations, and result.
 */
function applyReverifyResponse(data) {
    if (!data || typeof data !== "object") return;
    const res = data.result || data.verification_result || {};
    const nextViolations = Array.isArray(data.violations)
        ? data.violations
        : (Array.isArray(res.violations) ? res.violations : null);
    const nextDecision = (data.decision && typeof data.decision === "object") ? data.decision : null;

    if (nextViolations !== null) {
        violationsData = extractViolationsList(JSON.parse(JSON.stringify(nextViolations)));
        initialViolationsData = extractViolationsList(JSON.parse(JSON.stringify(nextViolations)));
    }
    if (nextDecision !== null) {
        decisionData = Object.assign({}, decisionData || {}, JSON.parse(JSON.stringify(nextDecision)));
        initialDecisionData = JSON.parse(JSON.stringify(decisionData));
        rawDecisionData = JSON.parse(JSON.stringify(decisionData));
    } else if (res && res.overall_confidence !== undefined && typeof decisionData === "object" && decisionData) {
        decisionData.overall_confidence = res.overall_confidence;
        decisionData.per_page_confidence = res.per_page_confidence || decisionData.per_page_confidence;
        decisionData.selected_layers = res.selected_layers || decisionData.selected_layers;
        decisionData.layer_scores = res.layer_scores || decisionData.layer_scores;
        decisionData.status = res.status || decisionData.status;
    }

    if (typeof ensureViolationIds === "function") ensureViolationIds();
    if (typeof syncDomAndViolations === "function") syncDomAndViolations();

    const outDir = (typeof outputDir !== "undefined" && outputDir)
        ? outputDir
        : ((window.VIEWER_DATA && window.VIEWER_DATA.outputDir) || "output");
    const cleanOutDir = outDir.split(":step_")[0];

    if (window.VIEWER_DATA) {
        window.VIEWER_DATA.violations = JSON.parse(JSON.stringify(violationsData));
        window.VIEWER_DATA.decision = JSON.parse(JSON.stringify(decisionData));
        window.VIEWER_DATA.verificationLayers = getActiveViewerVerificationLayers();
        window.VIEWER_DATA.layerScores = (decisionData && decisionData.layer_scores) || {};
    }

    if (window.parent && window.parent.runResultsCache) {
        [cleanOutDir, outDir, cleanOutDir.replace(/\\/g, "/")].forEach(k => {
            const entry = window.parent.runResultsCache[k];
            if (entry) {
                entry.violations = JSON.parse(JSON.stringify(violationsData));
                entry.decision = JSON.parse(JSON.stringify(decisionData));
                entry.dom = JSON.parse(JSON.stringify(domData));
            }
        });
    }

    clearPendingDomEdits();

    if (typeof saveCurrentPresetToClientCache === "function") saveCurrentPresetToClientCache();
    if (typeof updatePresetUIState === "function") updatePresetUIState();
    else {
        if (typeof renderDOMTree === "function") renderDOMTree();
        if (typeof renderViolationsList === "function") renderViolationsList();
        if (typeof renderSVGOverlays === "function") renderSVGOverlays();
        if (typeof renderSelectedEditor === "function") renderSelectedEditor();
        if (typeof renderDecisionLog === "function") renderDecisionLog();
        if (typeof renderPlanTab === "function") renderPlanTab();
        if (typeof renderLiveOutput === "function") renderLiveOutput();
    }

    if (typeof renderRuleTolerancesDrawer === "function" && typeof isRuleTolerancesOpen !== "undefined" && isRuleTolerancesOpen) {
        renderRuleTolerancesDrawer(true);
    }

    if (typeof window !== "undefined" && window.parent && window.parent !== window) {
        const updateMsg = {
            type: "RUN_RESULT_UPDATED",
            outputDir: cleanOutDir,
            preset: (decisionData && decisionData.chosen_preset) || "docling_fast",
            overall_confidence: decisionData && decisionData.overall_confidence,
            status: (decisionData && decisionData.status) || "ACCEPT",
            violationsCount: getViolationsList().length,
            perPageConfidence: (decisionData && decisionData.per_page_confidence) || {},
            totalPages: typeof totalPages !== "undefined" ? totalPages : 1,
        };
        try {
            if (typeof window.parent.updateRunsGridLiveEntry === "function") {
                window.parent.updateRunsGridLiveEntry(updateMsg);
            }
            window.parent.postMessage(updateMsg, "*");
            if (typeof window.parent.loadFileRunMappings === "function") {
                window.parent.loadFileRunMappings();
            }
        } catch (err) {
            // Cross-origin parent fallback
        }
    }
}

/**
 * Sends current DOM and active verification tests to POST /api/verify_layers
 * and updates viewer scoring and violations with the recalculated result.
 */
async function rerunTestsAfterDomEdit() {
    const outDir = (typeof outputDir !== "undefined" && outputDir)
        ? outputDir
        : ((window.VIEWER_DATA && window.VIEWER_DATA.outputDir) || "output");
    const cleanOutDir = outDir.split(":step_")[0];
    const activeLayers = getActiveViewerVerificationLayers();
    const editKinds = Array.from(pendingDomEditKinds);
    const affected = getAffectedLayersForPendingEdits();

    if (typeof showStatusBanner === "function") {
        showStatusBanner("Re-running active evaluation tests on edited DOM...", "info", 0);
    }

    try {
        const payload = {
            output_dir: cleanOutDir,
            dom: domData,
            verification_layers: activeLayers,
            language: typeof activeLanguage !== "undefined" ? activeLanguage : "en",
            edit_kinds: editKinds,
        };
        if (decisionData && decisionData.target_confidence_threshold !== undefined) {
            payload.target_threshold = decisionData.target_confidence_threshold;
        }
        const resp = await fetch("/api/verify_layers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.success) {
            if (typeof showStatusBanner === "function") {
                showStatusBanner(data.error || "Failed to re-run evaluation tests.", "error", 4000);
            }
            return;
        }

        applyReverifyResponse(data);

        const res = data.result || {};
        const scoreVal = res.overall_confidence !== undefined ? Number(res.overall_confidence).toFixed(4) : "1.0000";
        const names = (Array.isArray(data.affected_layers) && data.affected_layers.length > 0 ? data.affected_layers : affected)
            .map(lyr => (VIEWER_LAYER_META[lyr] && VIEWER_LAYER_META[lyr].short_name) || lyr);
        if (typeof showStatusBanner === "function") {
            showStatusBanner(
                `Re-ran ${names.join(", ") || "active tests"}: Score ${scoreVal} (${res.status || "ACCEPT"}), ${res.total_violations || 0} viols.`,
                "success",
                4500
            );
        }
    } catch (err) {
        if (typeof showStatusBanner === "function") {
            showStatusBanner(`Error re-running tests: ${err.message}`, "error", 4000);
        }
    }
}
