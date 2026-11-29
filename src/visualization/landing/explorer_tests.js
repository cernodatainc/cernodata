/**
 * src/visualization/landing/explorer_tests.js
 *
 * Run Explorer evaluation test editor: allows toggling active verification
 * tests after parsing finishes and recalculating scores via /api/verify_layers.
 */

const EXPLORER_LAYER_ORDER = ["symbols", "diacritics", "structure", "tables", "geometry"];

const EXPLORER_LAYER_FALLBACK = {
    symbols: { level: 1, short_name: "Symbols", name: "Symbols & Character Integrity" },
    diacritics: { level: 2, short_name: "Diacritics", name: "Language & Diacritic Accuracy" },
    structure: { level: 3, short_name: "Structure", name: "Structural & Semantic Hierarchy" },
    tables: { level: 4, short_name: "Tables", name: "Table Grid & Cell Alignment" },
    geometry: { level: 5, short_name: "Geometry", name: "Spatial Geometry & Decollision" },
};

const _reverifyBusyRuns = new Set();
const _runTestStatusMessages = {};

/**
 * Resolves verification layer metadata from shared catalog or local fallback.
 *
 * @returns {Object} Map of layerId -> metadata object.
 */
function _getExplorerLayerCatalog() {
    if (typeof window !== "undefined" && window.verificationLayerCatalog) {
        return window.verificationLayerCatalog;
    }
    return EXPLORER_LAYER_FALLBACK;
}

/**
 * Resolves canonical ordered layer IDs for a run, defaulting to all layers when unset.
 *
 * @param {Object|null} run - Run metadata record.
 * @returns {Array<string>} Ordered list of active layer IDs.
 */
function getRunSelectedLayers(run) {
    if (run && Array.isArray(run.selected_layers)) {
        const chosen = new Set(run.selected_layers.map(x => String(x).trim().toLowerCase()));
        return EXPLORER_LAYER_ORDER.filter(lyr => chosen.has(lyr));
    }
    return [...EXPLORER_LAYER_ORDER];
}

/**
 * Finds a run entry in window.explorerData matching runId or outputDir.
 *
 * @param {string} runId - Run identifier.
 * @param {string} outputDir - Run output directory.
 * @returns {Object|null} Run record or null.
 */
function _findExplorerRunRecord(runId, outputDir) {
    const allMappings = (window.explorerData && window.explorerData.all_mappings) || [];
    for (const doc of allMappings) {
        for (const r of (doc.runs || [])) {
            if ((runId && r.run_id === runId) || (outputDir && r.output_dir === outputDir)) {
                return r;
            }
        }
    }
    return null;
}

/**
 * Renders a compact test count badge for the File Runs table.
 *
 * @param {Object} run - Run record.
 * @returns {string} HTML pill markup.
 */
function renderRunTestsCompactBadge(run) {
    const catalog = _getExplorerLayerCatalog();
    const activeLayers = getRunSelectedLayers(run);
    const total = EXPLORER_LAYER_ORDER.length;
    const names = activeLayers.map(lyr => (catalog[lyr] && catalog[lyr].short_name) || lyr);
    const title = activeLayers.length > 0
        ? `Evaluation tests (${activeLayers.length}/${total}): ${names.join(", ")}`
        : "No evaluation tests active";
    return `<span class="run-tests-pill" title="${escapeHtml(title)}">${activeLayers.length}/${total} tests</span>`;
}

/**
 * Renders the interactive evaluation tests panel in the Run Explorer page breakdown view.
 *
 * @param {Object} doc - Document entry.
 * @param {Object} run - Selected run entry.
 * @returns {string} HTML string for #explorerRunTestsPanel.
 */
function renderExplorerRunTestsPanel(doc, run) {
    const catalog = _getExplorerLayerCatalog();
    const activeLayers = getRunSelectedLayers(run);
    const activeSet = new Set(activeLayers);
    const layerScores = (run && run.layer_scores && typeof run.layer_scores === "object") ? run.layer_scores : {};
    const runKey = run.run_id || run.output_dir || "";
    const isBusy = _reverifyBusyRuns.has(runKey);
    const statusText = _runTestStatusMessages[runKey] || "";
    const escRunId = escapeHtml(run.run_id || "");
    const escOutDir = escapeHtml(run.output_dir || run.run_id || "");

    const chipsHtml = EXPLORER_LAYER_ORDER.map(layerId => {
        const meta = catalog[layerId] || EXPLORER_LAYER_FALLBACK[layerId] || {};
        const isActive = activeSet.has(layerId);
        const level = meta.level || 1;
        const shortName = meta.short_name || layerId;
        const fullDesc = meta.description || meta.name || layerId;
        const rawScore = isActive && layerScores[layerId] !== undefined ? Number(layerScores[layerId]) : null;
        const scoreHtml = rawScore !== null && !Number.isNaN(rawScore)
            ? `<span class="explorer-test-score">${rawScore.toFixed(2)}</span>`
            : "";
        const busyCls = isBusy ? " busy" : "";
        const activeCls = isActive ? " active" : "";

        return `<button type="button" class="explorer-test-chip${activeCls}${busyCls}"`
            + ` ${isBusy ? "disabled" : ""}`
            + ` onclick="toggleExplorerRunTest('${escRunId}', '${escOutDir}', '${escapeHtml(layerId)}')"`
            + ` title="${escapeHtml(fullDesc)}">`
            + `<span class="explorer-test-check">${isActive ? "x" : ""}</span>`
            + `<span class="explorer-test-lvl">L${escapeHtml(level)}</span>`
            + `<span class="explorer-test-name">${escapeHtml(shortName)}</span>`
            + `${scoreHtml}</button>`;
    }).join("");

    const activeLayersJson = escapeHtml(JSON.stringify(activeLayers));

    return `<div class="explorer-tests-panel" id="explorerRunTestsPanel" data-run-id="${escRunId}">`
        + `<div class="explorer-tests-header">`
        + `<div class="explorer-tests-title-group">`
        + `<span class="explorer-tests-title">Evaluation tests</span>`
        + `<span class="explorer-tests-count">${activeLayers.length} / ${EXPLORER_LAYER_ORDER.length} active</span>`
        + `</div>`
        + `<div class="explorer-tests-actions">`
        + `<button type="button" class="btn btn-subtle btn-xs" ${isBusy ? "disabled" : ""} onclick="applyExplorerRunTestPreset('${escRunId}', '${escOutDir}', 'all')">All</button>`
        + `<button type="button" class="btn btn-subtle btn-xs" ${isBusy ? "disabled" : ""} onclick="applyExplorerRunTestPreset('${escRunId}', '${escOutDir}', 'text')">Text only</button>`
        + `<button type="button" class="btn btn-subtle btn-xs" ${isBusy ? "disabled" : ""} onclick="applyExplorerRunTestPreset('${escRunId}', '${escOutDir}', 'layout')">Layout</button>`
        + `<button type="button" class="btn btn-secondary btn-xs" ${isBusy ? "disabled" : ""} onclick="reverifyExplorerRun('${escRunId}', '${escOutDir}', JSON.parse('${activeLayersJson}'))">Re-run tests</button>`
        + `</div>`
        + `</div>`
        + `<div class="explorer-tests-chips">${chipsHtml}</div>`
        + `<div class="explorer-tests-status" id="explorerTestsStatus">${escapeHtml(statusText)}</div>`
        + `</div>`;
}

/**
 * Toggles a single evaluation test on an existing run and recalculates its score.
 *
 * @param {string} runId - Run identifier.
 * @param {string} outputDir - Run output directory.
 * @param {string} layerId - Verification layer ID to toggle.
 */
async function toggleExplorerRunTest(runId, outputDir, layerId) {
    const run = _findExplorerRunRecord(runId, outputDir);
    if (!run) return;
    const current = getRunSelectedLayers(run);
    const nextSet = new Set(current);
    if (nextSet.has(layerId)) {
        nextSet.delete(layerId);
    } else {
        nextSet.add(layerId);
    }
    const nextLayers = EXPLORER_LAYER_ORDER.filter(lyr => nextSet.has(lyr));
    await reverifyExplorerRun(runId, outputDir, nextLayers);
}

/**
 * Applies a quick test subset preset to an existing run and recalculates its score.
 *
 * @param {string} runId - Run identifier.
 * @param {string} outputDir - Run output directory.
 * @param {'all'|'text'|'layout'} presetKind - Preset identifier.
 */
async function applyExplorerRunTestPreset(runId, outputDir, presetKind) {
    let nextLayers = [...EXPLORER_LAYER_ORDER];
    if (presetKind === "text") {
        nextLayers = ["symbols", "diacritics"];
    } else if (presetKind === "layout") {
        nextLayers = ["structure", "tables", "geometry"];
    }
    await reverifyExplorerRun(runId, outputDir, nextLayers);
}

/**
 * Calls POST /api/verify_layers to re-evaluate an existing run with updated tests
 * and refreshes the Run Explorer UI and caches with recalculated scores.
 *
 * @param {string} runId - Run identifier.
 * @param {string} outputDir - Target run output directory.
 * @param {Array<string>} nextLayers - Updated verification layers list.
 */
async function reverifyExplorerRun(runId, outputDir, nextLayers) {
    const run = _findExplorerRunRecord(runId, outputDir);
    const runKey = (run && (run.run_id || run.output_dir)) || runId || outputDir;
    if (!runKey || _reverifyBusyRuns.has(runKey)) return;

    const prevConf = run && run.overall_confidence !== undefined ? Number(run.overall_confidence) : null;
    _reverifyBusyRuns.add(runKey);
    _runTestStatusMessages[runKey] = "Recalculating score...";
    if (typeof renderExplorerUI === "function") renderExplorerUI();

    try {
        const body = {
            output_dir: outputDir || runId,
            run_id: runId || outputDir,
            verification_layers: Array.isArray(nextLayers) ? nextLayers : EXPLORER_LAYER_ORDER,
        };
        if (run && run.language) body.language = run.language;
        if (run && run.target_threshold !== undefined && run.target_threshold !== null) {
            body.target_threshold = run.target_threshold;
        }

        const resp = await fetch("/api/verify_layers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.success) {
            _runTestStatusMessages[runKey] = data.error || "Failed to recalculate evaluation score.";
            return;
        }

        const res = data.result || {};
        if (data.file_run_mappings) {
            const mappings = data.file_run_mappings;
            if (mappings.file_sets) {
                mappings.file_sets = mappings.file_sets.filter(fs => fs.file_set !== "test_output");
            }
            if (mappings.all_mappings) {
                mappings.all_mappings = mappings.all_mappings.filter(
                    m => m.file_set !== "test_output" && m.file_name !== "test_output" && !m.file_path.includes("test_output")
                );
            }
            window.explorerData = mappings;
        } else if (run) {
            run.selected_layers = Array.isArray(res.selected_layers) ? res.selected_layers : nextLayers;
            run.layer_scores = res.layer_scores || {};
            run.overall_confidence = res.overall_confidence;
            run.per_page_confidence = res.per_page_confidence || {};
            run.violations_count = res.total_violations || 0;
            run.status = res.status || run.status;
        }

        if (window.runResultsCache) {
            if (runId) delete window.runResultsCache[runId];
            if (outputDir) delete window.runResultsCache[outputDir];
        }

        if (typeof updateRunsGridLiveEntry === "function" && res.overall_confidence !== undefined) {
            updateRunsGridLiveEntry({
                runId: runId,
                outputDir: outputDir || runId,
                preset: (run && run.preset) || "docling_fast",
                overall_confidence: res.overall_confidence,
                status: res.status || "ACCEPT",
                violationsCount: res.total_violations || 0,
                perPageConfidence: res.per_page_confidence || {},
            });
        }

        const newConf = res.overall_confidence !== undefined ? Number(res.overall_confidence) : null;
        if (newConf !== null) {
            const deltaText = (prevConf !== null)
                ? ` (${newConf - prevConf >= 0 ? "+" : ""}${(newConf - prevConf).toFixed(4)})`
                : "";
            _runTestStatusMessages[runKey] = `Updated score: ${newConf.toFixed(4)}${deltaText} | ${res.status || "ACCEPT"} | ${res.total_violations || 0} viols`;
        } else {
            _runTestStatusMessages[runKey] = "Evaluation tests updated.";
        }

        if (typeof loadPreviousRunsList === "function") {
            loadPreviousRunsList();
        }
        if (typeof activeRunOutputDir !== "undefined" && (activeRunOutputDir === outputDir || activeRunOutputDir === runId)) {
            if (typeof reloadViewerIframe === "function") {
                reloadViewerIframe(null, outputDir || runId);
            }
        }
    } catch (err) {
        _runTestStatusMessages[runKey] = `Error recalculating score: ${err.message}`;
    } finally {
        _reverifyBusyRuns.delete(runKey);
        if (typeof renderExplorerUI === "function") {
            renderExplorerUI();
        }
    }
}
