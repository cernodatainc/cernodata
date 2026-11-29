/**
 * src/visualization/data_shape/verification_tests.js
 *
 * Pre-parse evaluation test selection state, rendering, and synchronization
 * for the Planner Wizard and Web Hub Planning tab.
 */

const DEFAULT_VERIFICATION_LAYER_ORDER = ["symbols", "diacritics", "structure", "tables", "geometry"];

const DEFAULT_VERIFICATION_LAYER_CATALOG = {
    symbols: {
        level: 1,
        name: "Symbols & Character Integrity",
        short_name: "Symbols",
        description: "OCR noise, character corruption, punctuation soup, and alphanumeric density.",
        rerun_on_dom_edit: true,
        dom_edit_triggers: ["text_edit", "node_add", "node_delete", "node_split", "merge"],
    },
    diacritics: {
        level: 2,
        name: "Language & Diacritic Accuracy",
        short_name: "Diacritics",
        description: "Language-specific diacritic anomalies, foreign diacritic conflicts, and OCR substitution.",
        rerun_on_dom_edit: true,
        dom_edit_triggers: ["text_edit", "node_add", "node_delete", "node_split", "merge"],
    },
    structure: {
        level: 3,
        name: "Structural & Semantic Hierarchy",
        short_name: "Structure",
        description: "Heading hierarchy, orphan headings, empty structural containers, and ordering invariants.",
        rerun_on_dom_edit: true,
        dom_edit_triggers: ["type_change", "reorder", "text_edit", "node_add", "node_delete", "merge"],
    },
    tables: {
        level: 4,
        name: "Table Grid & Cell Alignment",
        short_name: "Tables",
        description: "Table grid consistency, row-column alignment, and tabular cell boundaries.",
        rerun_on_dom_edit: true,
        dom_edit_triggers: ["table_edit", "type_change", "node_delete"],
    },
    geometry: {
        level: 5,
        name: "Spatial Geometry & Decollision",
        short_name: "Geometry",
        description: "Bounding box validity, coordinate inversion, zero-area nodes, and spatial overlaps.",
        rerun_on_dom_edit: true,
        dom_edit_triggers: ["bbox_edit", "decollide", "node_add", "node_delete", "merge"],
    },
};

let verificationLayerOrder = [...DEFAULT_VERIFICATION_LAYER_ORDER];
let verificationLayerCatalog = JSON.parse(JSON.stringify(DEFAULT_VERIFICATION_LAYER_CATALOG));
let selectedVerificationLayers = [...DEFAULT_VERIFICATION_LAYER_ORDER];

window.verificationLayerCatalog = verificationLayerCatalog;
window.verificationLayerOrder = verificationLayerOrder;

/**
 * Hydrates verification layer metadata and default selections from /api/config response.
 *
 * @param {Object} cfg - Server configuration payload.
 */
function hydrateVerificationLayersConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (Array.isArray(cfg.verification_layers) && cfg.verification_layers.length > 0) {
        verificationLayerOrder = cfg.verification_layers.map(x => String(x));
        window.verificationLayerOrder = verificationLayerOrder;
    }
    if (cfg.verification_layer_metadata && typeof cfg.verification_layer_metadata === "object") {
        verificationLayerCatalog = Object.assign(
            {},
            JSON.parse(JSON.stringify(DEFAULT_VERIFICATION_LAYER_CATALOG)),
            cfg.verification_layer_metadata
        );
        window.verificationLayerCatalog = verificationLayerCatalog;
    }
    if (Array.isArray(cfg.default_verification_layers)) {
        setSelectedVerificationLayers(cfg.default_verification_layers);
    } else {
        renderVerificationTestsGrid();
    }
}

/**
 * Returns an ordered copy of currently selected verification layer IDs.
 *
 * @returns {Array<string>} Ordered list of canonical verification layer IDs.
 */
function getSelectedVerificationLayers() {
    return [...selectedVerificationLayers];
}

/**
 * Sets active verification layers (allowing explicit empty array) and re-renders UI.
 *
 * @param {Array<string>} layers - Layer IDs to select.
 */
function setSelectedVerificationLayers(layers) {
    if (!Array.isArray(layers)) return;
    const knownSet = new Set(verificationLayerOrder);
    const chosenSet = new Set(layers.map(x => String(x).trim().toLowerCase()).filter(x => knownSet.has(x)));
    selectedVerificationLayers = verificationLayerOrder.filter(lyr => chosenSet.has(lyr));
    renderVerificationTestsGrid();
}

/**
 * Compares two verification layer lists as sets (order-insensitive).
 *
 * @param {Array<string>|null|undefined} layersA - First layer list.
 * @param {Array<string>|null|undefined} layersB - Second layer list.
 * @returns {boolean} True when both define the same set of layers.
 */
function areVerificationLayersEqual(layersA, layersB) {
    if (!Array.isArray(layersA) && !Array.isArray(layersB)) return true;
    const normA = Array.isArray(layersA) ? layersA.map(x => String(x).trim().toLowerCase()) : [...verificationLayerOrder];
    const normB = Array.isArray(layersB) ? layersB.map(x => String(x).trim().toLowerCase()) : [...verificationLayerOrder];
    const setA = new Set(normA);
    const setB = new Set(normB);
    if (setA.size !== setB.size) return false;
    for (const item of setA) {
        if (!setB.has(item)) return false;
    }
    return true;
}

/**
 * Toggles a single verification layer in the planner selection.
 *
 * @param {string} layerId - Canonical verification layer identifier.
 */
function toggleVerificationLayer(layerId) {
    const clean = String(layerId || "").trim().toLowerCase();
    if (!verificationLayerOrder.includes(clean)) return;
    if (selectedVerificationLayers.includes(clean)) {
        selectedVerificationLayers = selectedVerificationLayers.filter(x => x !== clean);
    } else {
        const nextSet = new Set([...selectedVerificationLayers, clean]);
        selectedVerificationLayers = verificationLayerOrder.filter(lyr => nextSet.has(lyr));
    }
    renderVerificationTestsGrid();
}

/**
 * Applies a quick preset subset of evaluation tests in the planner.
 *
 * @param {'all'|'text'|'layout'} presetKind - Preset subset identifier.
 */
function applyVerificationLayerPreset(presetKind) {
    if (presetKind === "text") {
        setSelectedVerificationLayers(["symbols", "diacritics"]);
    } else if (presetKind === "layout") {
        setSelectedVerificationLayers(["structure", "tables", "geometry"]);
    } else {
        setSelectedVerificationLayers([...verificationLayerOrder]);
    }
}

/**
 * Renders interactive evaluation test selection cards into #verificationTestsGrid.
 */
function renderVerificationTestsGrid() {
    const container = document.getElementById("verificationTestsGrid");
    if (container) {
        container.innerHTML = "";
        verificationLayerOrder.forEach(layerId => {
            const meta = verificationLayerCatalog[layerId] || {};
            const isSelected = selectedVerificationLayers.includes(layerId);
            const level = meta.level || 1;
            const name = meta.name || layerId;
            const desc = meta.description || "";
            const rerunLabel = meta.rerun_on_dom_edit !== false ? "Re-runnable on DOM edit" : "Parse-time only";

            const card = document.createElement("label");
            card.className = "verification-test-card" + (isSelected ? " selected" : "");
            card.setAttribute("data-layer-id", layerId);
            card.innerHTML = `
                <div class="verification-test-top">
                    <div class="verification-test-title-row">
                        <input type="checkbox" class="verification-test-checkbox" ${isSelected ? "checked" : ""} />
                        <span class="test-level-pill">L${escapeHtml(level)}</span>
                        <span class="verification-test-name">${escapeHtml(name)}</span>
                    </div>
                    <span class="test-rerun-tag">${escapeHtml(rerunLabel)}</span>
                </div>
                <div class="verification-test-desc">${escapeHtml(desc)}</div>
            `;
            const chk = card.querySelector("input");
            if (chk) {
                chk.onchange = () => toggleVerificationLayer(layerId);
            }
            container.appendChild(card);
        });
    }
    renderPlanTestsSummary();
}

/**
 * Renders active evaluation tests summary chips in the planner sidebar.
 */
function renderPlanTestsSummary() {
    const summaryEl = document.getElementById("planTestsSummary");
    if (!summaryEl) return;

    const total = verificationLayerOrder.length;
    const count = selectedVerificationLayers.length;
    const chipsHtml = selectedVerificationLayers.map(layerId => {
        const meta = verificationLayerCatalog[layerId] || {};
        const shortName = meta.short_name || meta.name || layerId;
        const level = meta.level || 1;
        return `<span class="plan-test-chip">L${escapeHtml(level)} ${escapeHtml(shortName)}</span>`;
    }).join("");

    const emptyWarn = count === 0
        ? `<div class="plan-tests-warning">No tests selected: parsing will accept output with score 1.0000 until tests are enabled.</div>`
        : "";

    summaryEl.innerHTML = `
        <div class="plan-tests-summary-header">
            <span class="plan-tests-summary-title">Evaluation tests</span>
            <span class="plan-tests-summary-count">${count} / ${total} selected</span>
        </div>
        <div class="plan-tests-chips">${chipsHtml}</div>
        ${emptyWarn}
    `;
}
