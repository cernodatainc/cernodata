/**
 * src/visualization/landing/execution.js
 *
 * Pipeline execution triggering, asynchronous progress polling,
 * execution console logging, and preset rerun actions.
 */

let progressInterval = null;

/**
 * Triggers end-to-end document extraction pipeline execution via POST /api/run.
 *
 * @param {boolean} [withPlan=false] - Whether to include planner questionnaire parameters.
 */
async function triggerRunPipeline(withPlan = false) {
    let pdfPath = document.getElementById('inpPdfPath').value.trim();
    const docPathEl = document.getElementById('docPath');
    if (!pdfPath && docPathEl && docPathEl.value.trim()) {
        pdfPath = docPathEl.value.trim();
        document.getElementById('inpPdfPath').value = pdfPath;
    }
    const language = document.getElementById('inpLanguage').value;
    const threshold = parseFloat(document.getElementById('inpThreshold').value);
    const preset = document.getElementById('inpPreset').value;
    const alignSkew = document.getElementById('inpAlignSkew').checked;
    const visualize = document.getElementById('inpVisualize').checked;
    const forceRerun = document.getElementById('inpForceRerun') ? document.getElementById('inpForceRerun').checked : false;
    const selectedLayers = (typeof getSelectedVerificationLayers === 'function') ? getSelectedVerificationLayers() : null;

    if (!pdfPath) {
        alert("Please provide an input document path.");
        if (typeof resetSubmitPlanButton === 'function') resetSubmitPlanButton();
        return;
    }

    // Check if a previous run is already available for this document and preset
    if (!forceRerun && typeof availableRuns !== 'undefined') {
        const targetDocName = pdfPath.split(/[/\\]/).pop().toLowerCase();
        const existingRun = availableRuns.find(r => {
            const docName = (r.document_name || r.document_path || '').split(/[/\\]/).pop().toLowerCase();
            const rPreset = (r.chosen_preset || '').toLowerCase();
            return docName === targetDocName && rPreset === preset.toLowerCase();
        });
        if (existingRun) {
            const existingConf = (existingRun.overall_confidence !== undefined && existingRun.overall_confidence !== null)
                ? Number(existingRun.overall_confidence)
                : 1.0;
            const meetsThreshold = Number.isNaN(threshold) || existingConf >= threshold;
            const layersMatch = !selectedLayers || (typeof areVerificationLayersEqual === 'function' ? areVerificationLayersEqual(existingRun.selected_layers, selectedLayers) : true);
            if (meetsThreshold && layersMatch) {
                const conf = existingRun.overall_confidence !== undefined ? Number(existingRun.overall_confidence).toFixed(4) : "1.0000";
                appendLog(`[INFO] Found previous run for '${targetDocName}' with preset '${preset}' in '${existingRun.dir_path}' (Confidence: ${conf}). Loading existing result without rerun.`);
                await choosePreviousRun(existingRun.dir_path);
                if (typeof resetSubmitPlanButton === 'function') resetSubmitPlanButton();
                switchNavTab('results');
                return;
            }
            appendLog(`[INFO] Previous run for '${targetDocName}' with preset '${preset}' (Confidence: ${existingConf.toFixed(4)}) is below threshold ${threshold.toFixed(2)}. Running evaluation and fallback...`);
        }
    }

    resetProgressUI();
    if (typeof startExplorerActiveRun === 'function') {
        startExplorerActiveRun(pdfPath, preset, language);
    } else {
        switchNavTab('progress');
    }

    appendLog(`[START] Initiating pipeline run for '${pdfPath}' (Preset: ${preset}, Lang: ${language})...`);

    const payload = {
        pdf_path: pdfPath,
        language: language,
        target_threshold: threshold,
        preset: preset,
        align_skew: alignSkew,
        visualize: visualize,
        with_plan: withPlan,
        force_rerun: forceRerun,
        verification_layers: selectedLayers
    };

    if (withPlan) {
        const primBadge = document.getElementById('planPrimaryBadge');
        const fbBadge = document.getElementById('planFallbackBadge');
        const hasWizardState = typeof selectedTaxonomy !== 'undefined';
        let effectiveOrder = (typeof suggestedOrder !== 'undefined' && Array.isArray(suggestedOrder))
            ? [...suggestedOrder]
            : [];
        if (typeof overridePrimary !== 'undefined' && overridePrimary && effectiveOrder[0] !== overridePrimary) {
            effectiveOrder = [overridePrimary, ...effectiveOrder.filter(p => p !== overridePrimary)];
        }
        payload.plan_config = {
            taxonomy: hasWizardState
                ? selectedTaxonomy
                : (document.getElementById('planTaxonomy') ? document.getElementById('planTaxonomy').value : 'general_text'),
            target: (typeof selectedTarget !== 'undefined') ? selectedTarget : undefined,
            security: (typeof selectedSecurity !== 'undefined') ? selectedSecurity : 'air_gapped_local',
            target_use_case: document.getElementById('planTarget') ? document.getElementById('planTarget').value : 'rag_vector_search',
            latency: document.getElementById('planLatency') ? document.getElementById('planLatency').value : 'balanced',
            hardware: document.getElementById('planHardware') ? document.getElementById('planHardware').value : 'cpu',
            override_primary: (typeof overridePrimary !== 'undefined') ? overridePrimary : null,
            override_order: effectiveOrder.length > 0 ? effectiveOrder : null,
            primary_preset: primBadge ? primBadge.textContent.trim() : preset,
            fallback_preset: fbBadge ? fbBadge.textContent.trim() : null,
            verification_layers: selectedLayers
        };
    }

    startProgressPolling();

    try {
        const resp = await fetch('/api/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!resp.ok) {
            const errData = await resp.json().catch(() => ({}));
            appendLog(`[ERROR] Pipeline run failed: ${errData.error || resp.statusText}`);
            updateProgressStatus('ERROR', 'Pipeline execution error.');
            stopProgressPolling();
            if (typeof resetSubmitPlanButton === 'function') resetSubmitPlanButton();
            return;
        }

        const result = await resp.json();
        onPipelineCompleted(result);
    } catch (e) {
        appendLog(`[ERROR] Network or server communication error: ${e.message}`);
        updateProgressStatus('ERROR', e.message);
        stopProgressPolling();
        if (typeof resetSubmitPlanButton === 'function') resetSubmitPlanButton();
    }
}

/**
 * Resets the progress bar, step cards, and milestone badges to initial state.
 */
function resetProgressUI() {
    const spinner = document.getElementById('progressSpinner');
    if (spinner) spinner.classList.remove('hidden');
    const fillBar = document.getElementById('progressFillBar');
    if (fillBar) fillBar.style.width = '10%';
    const pctText = document.getElementById('progressPercentText');
    if (pctText) pctText.textContent = '10%';
    const stepText = document.getElementById('progressCurrentStepText');
    if (stepText) stepText.textContent = 'Starting ingestion...';
    const statusBadge = document.getElementById('progressStatusBadge');
    if (statusBadge) {
        statusBadge.textContent = 'PARSING';
        statusBadge.className = 'badge badge-running';
    }
    const navBadge = document.getElementById('navBadgeProgress');
    if (navBadge) navBadge.textContent = 'Running';
    const banner = document.getElementById('progressCompletionBanner');
    if (banner) banner.style.display = 'none';

    for (let i = 1; i <= 5; i++) {
        const card = document.getElementById('stepCard' + i);
        if (card) {
            card.className = 'step-card' + (i === 1 ? ' active' : '');
        }
    }
}

/**
 * Starts periodic background polling of /api/progress endpoint.
 */
function startProgressPolling() {
    stopProgressPolling();
    progressInterval = setInterval(async () => {
        try {
            const resp = await fetch('/api/progress');
            if (resp.ok) {
                const data = await resp.json();
                if (data) {
                    const spinner = document.getElementById('progressSpinner');
                    if (data.status === 'running') {
                        if (spinner) spinner.classList.remove('hidden');
                    } else if (data.status === 'completed' || data.status === 'error') {
                        if (spinner) spinner.classList.add('hidden');
                    }

                    if (data.progress !== undefined) {
                        const fillBar = document.getElementById('progressFillBar');
                        if (fillBar) fillBar.style.width = data.progress + '%';
                        const pctText = document.getElementById('progressPercentText');
                        if (pctText) pctText.textContent = data.progress + '%';
                    }
                    if (data.current_step) {
                        const stepText = document.getElementById('progressCurrentStepText');
                        if (stepText) stepText.textContent = data.current_step;
                    }
                    if (data.logs && Array.isArray(data.logs)) {
                        const consoleEl = document.getElementById('progressLogConsole');
                        consoleEl.textContent = data.logs.join('\n');
                        consoleEl.scrollTop = consoleEl.scrollHeight;
                    }
                    if (data.step_index) {
                        for (let i = 1; i <= 5; i++) {
                            const card = document.getElementById('stepCard' + i);
                            if (card) {
                                if (i < data.step_index) card.className = 'step-card done';
                                else if (i === data.step_index) card.className = 'step-card active';
                                else card.className = 'step-card';
                            }
                        }
                    }

                    if (window.activeParsingRun && window.activeParsingRun.status === 'running') {
                        if (data.progress !== undefined) window.activeParsingRun.progress = data.progress;
                        if (data.current_step) window.activeParsingRun.current_step = data.current_step;
                        if (data.step_index) window.activeParsingRun.step_index = data.step_index;
                        if (data.logs && Array.isArray(data.logs) && data.logs.length > 0) {
                            window.activeParsingRun.logs = data.logs;
                        }
                        if (data.status === 'error') {
                            window.activeParsingRun.status = 'error';
                            window.activeParsingRun.error = data.error || data.current_step;
                        }
                        if (typeof updateExplorerProgressUI === 'function') {
                            updateExplorerProgressUI();
                        }
                    }
                }
            }
        } catch (e) {
            // Ignore transient network errors during rapid polling
        }
    }, 400);
}

/**
 * Stops active progress polling timer.
 */
function stopProgressPolling() {
    if (progressInterval) {
        clearInterval(progressInterval);
        progressInterval = null;
    }
}

/**
 * Handles completed pipeline execution response and transitions UI to results view.
 *
 * @param {Object} result - Execution result payload returned by backend.
 */
async function onPipelineCompleted(result) {
    stopProgressPolling();
    if (typeof resetSubmitPlanButton === 'function') resetSubmitPlanButton();
    const spinner = document.getElementById('progressSpinner');
    if (spinner) spinner.classList.add('hidden');
    const fillBar = document.getElementById('progressFillBar');
    if (fillBar) fillBar.style.width = '100%';
    const pctText = document.getElementById('progressPercentText');
    if (pctText) pctText.textContent = '100%';
    const stepText = document.getElementById('progressCurrentStepText');
    if (stepText) stepText.textContent = 'Ingestion and verification finished.';
    if (typeof runOutputTestSuiteCheck === 'function') runOutputTestSuiteCheck(true);
    const statusBadge = document.getElementById('progressStatusBadge');
    if (statusBadge) {
        statusBadge.textContent = 'COMPLETED';
        statusBadge.className = 'badge badge-success';
    }
    const navBadge = document.getElementById('navBadgeProgress');
    if (navBadge) navBadge.textContent = 'Done';

    for (let i = 1; i <= 5; i++) {
        const card = document.getElementById('stepCard' + i);
        if (card) card.className = 'step-card done';
    }

    const dec = result.decision || {};
    const viols = result.violations || [];
    const summaryStr = `Status: ${dec.status || 'ACCEPT'} | Confidence: ${Number(dec.overall_confidence || 1.0).toFixed(4)} | Preset: ${dec.chosen_preset || 'docling_fast'} | Violations: ${viols.length}`;
    const summaryText = document.getElementById('progressSummaryText');
    if (summaryText) summaryText.textContent = summaryStr;
    const banner = document.getElementById('progressCompletionBanner');
    if (banner) banner.style.display = 'flex';

    if (window.activeParsingRun) {
        window.activeParsingRun.status = 'completed';
        window.activeParsingRun.progress = 100;
        window.activeParsingRun.step_index = 5;
        window.activeParsingRun.current_step = 'Ingestion and verification finished.';
        window.activeParsingRun.summary = summaryStr;
        if (typeof updateExplorerProgressUI === 'function') {
            updateExplorerProgressUI();
        }
    }

    appendLog(`[COMPLETE] ${summaryStr}`);

    if (window.runResultsCache) {
        if (typeof activeRunOutputDir !== 'undefined') delete window.runResultsCache[activeRunOutputDir];
        delete window.runResultsCache.output;
    }
    if (typeof activeRunOutputDir !== 'undefined') activeRunOutputDir = 'output';

    if (typeof refreshResultsData === 'function') refreshResultsData();
    if (typeof reloadViewerIframe === 'function') reloadViewerIframe(1, 'output');
    if (typeof loadPreviousRunsList === 'function') loadPreviousRunsList();
    if (typeof loadFileRunMappings === 'function') {
        await loadFileRunMappings();
    }

    if (window.activeParsingRun) {
        const wasViewingActive = (typeof currentExplorerScope !== 'undefined' && currentExplorerScope === 'run'
            && typeof currentExplorerRun !== 'undefined' && currentExplorerRun === window.activeParsingRun.run_id);
        const completedPreset = dec.chosen_preset || window.activeParsingRun.preset;
        window.activeParsingRun = null;

        if (wasViewingActive && window.explorerData && Array.isArray(window.explorerData.all_mappings)) {
            const matchedDoc = window.explorerData.all_mappings.find(m => m.file_path === currentExplorerDoc);
            if (matchedDoc && Array.isArray(matchedDoc.runs) && matchedDoc.runs.length > 0) {
                const matchedRun = matchedDoc.runs.find(r => r.preset === completedPreset) || matchedDoc.latest_run || matchedDoc.runs[0];
                if (matchedRun) {
                    currentExplorerRun = matchedRun.run_id || matchedRun.output_dir;
                }
            }
        }
        if (typeof renderExplorerUI === 'function') {
            renderExplorerUI();
        }
    }

    setTimeout(() => {
        switchNavTab('results');
    }, 1200);
}

/**
 * Updates progress status badge label and styling.
 *
 * @param {string} status - Status code string ('PARSING', 'COMPLETED', 'ERROR').
 * @param {string} message - Descriptive status message.
 */
function updateProgressStatus(status, message) {
    const spinner = document.getElementById('progressSpinner');
    if (spinner && (status === 'ERROR' || status === 'COMPLETED')) {
        spinner.classList.add('hidden');
    }
    const badge = document.getElementById('progressStatusBadge');
    if (badge) {
        badge.textContent = status;
        badge.className = status === 'ERROR' ? 'badge badge-error' : 'badge badge-running';
    }
    const stepText = document.getElementById('progressCurrentStepText');
    if (stepText) stepText.textContent = message;

    if (window.activeParsingRun) {
        if (status === 'ERROR') {
            window.activeParsingRun.status = 'error';
            window.activeParsingRun.error = message;
        } else if (status === 'COMPLETED') {
            window.activeParsingRun.status = 'completed';
        }
        window.activeParsingRun.current_step = message;
        if (typeof updateExplorerProgressUI === 'function') {
            updateExplorerProgressUI();
        }
    }
}

/**
 * Appends a timestamped message line to the console output container.
 *
 * @param {string} line - Log message line.
 */
function appendLog(line) {
    const consoleEl = document.getElementById('progressLogConsole');
    const now = new Date().toISOString().substring(11, 19);
    const formattedLine = `[${now}] ${line}`;
    if (consoleEl) {
        consoleEl.textContent += `\n${formattedLine}`;
        consoleEl.scrollTop = consoleEl.scrollHeight;
    }
    if (window.activeParsingRun) {
        if (!Array.isArray(window.activeParsingRun.logs)) {
            window.activeParsingRun.logs = [];
        }
        window.activeParsingRun.logs.push(formattedLine);
        if (typeof updateExplorerProgressUI === 'function') {
            updateExplorerProgressUI();
        }
    }
}

/**
 * Triggers alternative preset rerun for currently selected document.
 * Checks in-memory and disk caches before executing remote pipeline.
 *
 * @param {string} presetName - Alternative preset identifier.
 */
async function triggerRerunWithPreset(presetName) {
    const pdfPath = document.getElementById('inpPdfPath').value.trim() || 'src/e2e/Document 8.pdf';
    const language = document.getElementById('inpLanguage').value || 'pl';

    // Check if an existing run is already available for this document and preset
    if (typeof availableRuns !== 'undefined') {
        const targetDocName = pdfPath.split(/[/\\]/).pop().toLowerCase();
        const existingRun = availableRuns.find(r => {
            const docName = (r.document_name || r.document_path || '').split(/[/\\]/).pop().toLowerCase();
            const rPreset = (r.chosen_preset || '').toLowerCase();
            return docName === targetDocName && rPreset === presetName.toLowerCase();
        });

        if (existingRun) {
            appendLog(`[INFO] Found previous run for '${targetDocName}' with preset '${presetName}' in '${existingRun.dir_path}'. Loading existing result without rerun.`);
            await choosePreviousRun(existingRun.dir_path);
            switchNavTab('results');
            return;
        }
    }

    appendLog(`[RERUN] Triggering live rerun with preset '${presetName}' for '${pdfPath}'...`);
    resetProgressUI();
    if (typeof startExplorerActiveRun === 'function') {
        startExplorerActiveRun(pdfPath, presetName, language);
    } else {
        switchNavTab('progress');
    }
    startProgressPolling();

    const rerunLayers = (typeof getSelectedVerificationLayers === 'function') ? getSelectedVerificationLayers() : null;
    try {
        const resp = await fetch('/api/rerun', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ preset: presetName, pdf_path: pdfPath, language: language, verification_layers: rerunLayers })
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            appendLog(`[ERROR] Rerun failed: ${err.error || resp.statusText}`);
            updateProgressStatus('ERROR', 'Rerun failure');
            stopProgressPolling();
            return;
        }
        const result = await resp.json();
        if (result.cached) {
            appendLog(`[CACHE HIT] Loaded previous result for preset '${presetName}' without re-executing pipeline.`);
        }
        onPipelineCompleted(result);
    } catch (e) {
        appendLog(`[ERROR] Network error during rerun: ${e.message}`);
        updateProgressStatus('ERROR', e.message);
        stopProgressPolling();
    }
}

/**
 * Triggers forced re-evaluation and pipeline rerun for target preset, bypassing all caches.
 *
 * @param {string} presetName - Preset identifier ('docling_fast', 'docling_deep').
 * @param {string|null} [docName=null] - Document filename.
 */
async function triggerForceRerunPreset(presetName, docName = null) {
    const pdfPath = docName || (document.getElementById('inpPdfPath') ? document.getElementById('inpPdfPath').value.trim() : '') || 'src/e2e/Document 8.pdf';
    const language = (document.getElementById('inpLanguage') ? document.getElementById('inpLanguage').value : '') || 'pl';

    appendLog(`[FORCE RERUN] Triggering live forced rerun with preset '${presetName}' for '${pdfPath}' (bypassing caches)...`);
    resetProgressUI();
    if (typeof startExplorerActiveRun === 'function') {
        startExplorerActiveRun(pdfPath, presetName, language);
    } else {
        switchNavTab('progress');
    }
    startProgressPolling();

    const forceLayers = (typeof getSelectedVerificationLayers === 'function') ? getSelectedVerificationLayers() : null;
    try {
        const resp = await fetch('/api/rerun', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ preset: presetName, pdf_path: pdfPath, language: language, force: true, force_rerun: true, verification_layers: forceLayers })
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            appendLog(`[ERROR] Force rerun failed: ${err.error || resp.statusText}`);
            updateProgressStatus('ERROR', 'Force rerun failure');
            stopProgressPolling();
            return;
        }
        const result = await resp.json();
        appendLog(`[SUCCESS] Force rerun completed for preset '${presetName}'.`);
        onPipelineCompleted(result);
        if (typeof loadRunsGrid === 'function') {
            loadRunsGrid(pdfPath);
        }
    } catch (e) {
        appendLog(`[ERROR] Network error during force rerun: ${e.message}`);
        updateProgressStatus('ERROR', e.message);
        stopProgressPolling();
    }
}

