const form = document.querySelector("#lookup-form");
const input = document.querySelector("#mac-input");
const inputHint = document.querySelector("#input-hint");
const lookupButton = document.querySelector("#lookup-button");
const appTabs = [
  document.querySelector("#lookup-tab"),
  document.querySelector("#soc-tab"),
  document.querySelector("#socsee-tab"),
  document.querySelector("#pscan-tab"),
];
const appPanels = [
  document.querySelector("#lookup-view"),
  document.querySelector("#soc-view"),
  document.querySelector("#socsee-view"),
  document.querySelector("#pscan-view"),
];
const socConstructionDialog = document.querySelector("#soc-construction-dialog");
const brand = document.querySelector(".brand");
const brandName = document.querySelector("#brand-name");
const resultError = document.querySelector("#result-error");
const assessment = document.querySelector("#assessment");
const rawResponseHeading = document.querySelector("#raw-response-heading");
const rawResponse = document.querySelector("#raw-response");
const bulkForm = document.querySelector("#bulk-form");
const bulkInput = document.querySelector("#bulk-input");
const bulkButton = document.querySelector("#bulk-button");
const bulkStatus = document.querySelector("#bulk-status");
const bulkSummary = document.querySelector("#bulk-summary");
const bulkResults = document.querySelector("#bulk-results");
const vtForm = document.querySelector("#vt-form");
const vtApiKey = document.querySelector("#vt-api-key");
const vtOperation = document.querySelector("#vt-operation");
const vtValueLabel = document.querySelector("#vt-value-label");
const vtValue = document.querySelector("#vt-value");
const vtFile = document.querySelector("#vt-file");
const vtValueHint = document.querySelector("#vt-value-hint");
const vtSubmit = document.querySelector("#vt-submit");
const vtStatus = document.querySelector("#vt-status");
const vtResponseHeading = document.querySelector("#vt-response-heading");
const vtResponse = document.querySelector("#vt-response");
const pscanForm = document.querySelector("#pscan-form");
const pscanType = document.querySelector("#pscan-type");
const pscanConfirm = document.querySelector("#pscan-confirm");
const pscanSubmit = document.querySelector("#pscan-submit");
const pscanStatus = document.querySelector("#pscan-status");
const pscanResponseHeading = document.querySelector("#pscan-response-heading");
const pscanResponse = document.querySelector("#pscan-response");

let lookupInProgress = false;
let bulkInProgress = false;
let nextMacRequestAt = 0;
let macRateLimit = null;
let macRequestsInFlight = 0;
const macRequestIntervalMs = 41;
let vtRequestInProgress = false;
let pscanInProgress = false;

function normalizeMac(value) {
  const text = value.trim().toUpperCase();
  const macPattern = /(?:^|[^0-9A-F])([0-9A-F]{2}(?:[:-\s][0-9A-F]{2}){5}|[0-9A-F]{4}(?:\.[0-9A-F]{4}){2}|[0-9A-F]{12})(?![0-9A-F])/;
  const match = text.match(macPattern);
  if (!match) return null;

  const compact = match[1].replace(/[^0-9A-F]/g, "");
  if (compact.length !== 12 || /^0{12}$/.test(compact) || /^F{12}$/.test(compact)) return null;
  return compact.match(/.{2}/g).join(":");
}

function normalizeBulkMac(value) {
  const compact = value.trim().toUpperCase().replace(/[:.\-\s]/g, "");
  if (!/^[0-9A-F]{12}$/.test(compact) || /^0{12}$/.test(compact) || /^F{12}$/.test(compact)) return null;
  return compact.match(/.{2}/g).join(":");
}

function formatMacInput(value) {
  const compact = value.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 12);
  const groups = compact.match(/.{1,2}/g) || [];
  const trailingColon = compact.length > 0 && compact.length < 12 && compact.length % 2 === 0;
  return groups.join(":") + (trailingColon ? ":" : "");
}

function cursorPositionForHexCount(value, count) {
  if (count === 0) return 0;
  let digitsSeen = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (/[0-9A-F]/.test(value[index])) digitsSeen += 1;
    if (digitsSeen === count) return value[index + 1] === ":" ? index + 2 : index + 1;
  }
  return value.length;
}

function applyMacInputFormat() {
  const currentValue = input.value;
  const cursor = input.selectionStart ?? currentValue.length;
  const digitsBeforeCursor = currentValue.slice(0, cursor).replace(/[^0-9A-F]/gi, "").length;
  const compact = currentValue.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 12);
  input.value = formatMacInput(compact);
  const formattedCursor = cursorPositionForHexCount(input.value, Math.min(digitsBeforeCursor, compact.length));
  input.setSelectionRange(formattedCursor, formattedCursor);
}

function displayResult(data) {
  resultError.textContent = "";
  resultError.hidden = true;
  rawResponseHeading.textContent = "API RESPONSE / PRETTY JSON";
  rawResponseHeading.hidden = false;
  rawResponse.textContent = JSON.stringify(data, null, 2);
  rawResponse.hidden = false;
}

function displayError(message, responseData) {
  resultError.textContent = message;
  resultError.hidden = false;
  assessment.hidden = true;
  if (responseData !== undefined) {
    rawResponseHeading.textContent = "API RESPONSE / PRETTY JSON";
    rawResponseHeading.hidden = false;
    rawResponse.textContent = JSON.stringify(responseData, null, 2);
    rawResponse.hidden = false;
  } else {
    rawResponseHeading.hidden = true;
    rawResponse.textContent = "";
    rawResponse.hidden = true;
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function updateMacRateLimit(headers) {
  const limitHeader = headers.get("x-ratelimit-limit");
  const remainingHeader = headers.get("x-ratelimit-remaining");
  const resetHeader = headers.get("x-ratelimit-reset");
  if (limitHeader === null || remainingHeader === null || resetHeader === null) return;

  const limit = Number(limitHeader);
  const remaining = Number(remainingHeader);
  const reset = Number(resetHeader);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || !Number.isFinite(reset)) return;

  const resetAt = reset * 1000;
  if (!macRateLimit || macRateLimit.resetAt !== resetAt) {
    macRateLimit = { limit, remaining, resetAt };
  } else {
    macRateLimit.remaining = Math.min(macRateLimit.remaining, remaining);
  }
}

async function waitForMacRequestSlot() {
  while (true) {
    const now = Date.now();
    if (macRateLimit && now >= macRateLimit.resetAt) macRateLimit = null;
    if (macRateLimit && macRateLimit.remaining - macRequestsInFlight <= 0) {
      const waitTime = macRequestsInFlight > 0
        ? 50
        : Math.max(50, macRateLimit.resetAt - now + 50);
      await delay(waitTime);
      continue;
    }

    const startAt = Math.max(now, nextMacRequestAt);
    nextMacRequestAt = startAt + macRequestIntervalMs;
    if (startAt > now) await delay(startAt - now);
    if (macRateLimit && Date.now() >= macRateLimit.resetAt) macRateLimit = null;
    if (macRateLimit && macRateLimit.remaining - macRequestsInFlight <= 0) {
      await delay(macRequestsInFlight > 0 ? 50 : Math.max(50, macRateLimit.resetAt - Date.now() + 50));
      continue;
    }
    return;
  }
}

async function requestMacLookup(mac) {
  await waitForMacRequestSlot();
  macRequestsInFlight += 1;
  try {
    const response = await fetch(`/api/maclookup/${encodeURIComponent(mac)}`);
    updateMacRateLimit(response.headers);
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      if (!response.ok) {
        return {
          data: { error: { message: `The lookup service returned HTTP ${response.status} with a non-JSON response.` } },
          status: response.status,
          ok: false,
        };
      }
      throw new Error(`The lookup service returned unreadable data (HTTP ${response.status}).`);
    }
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw new Error("The lookup service returned an invalid response.");
    }
    if (response.ok && typeof data.success !== "boolean") {
      throw new Error("The lookup service returned an invalid response.");
    }
    return { data, status: response.status, ok: response.ok };
  } finally {
    macRequestsInFlight -= 1;
  }
}

function createTextElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function getMacAssessment(mac, data) {
  const locallyAdministered = (Number.parseInt(mac.slice(0, 2), 16) & 2) !== 0;
  const apiRandomized = data.isRand === true;
  const vendorFound = data.found === true;

  if (apiRandomized) {
    return {
      label: "RANDOMIZED / API-FLAGGED",
      explanation: "MACLookup reports this address as randomizable.",
      originalScore: 0,
      randomizedScore: 100,
      vendorFound,
    };
  }
  if (locallyAdministered) {
    return {
      label: "LOCALLY ADMINISTERED / LIKELY RANDOMIZED",
      explanation: "The local-address bit is set. This often indicates a randomized address, but can also be manually assigned.",
      originalScore: 0,
      randomizedScore: 75,
      vendorFound,
    };
  }
  if (vendorFound) {
    return {
      label: "GLOBALLY ADMINISTERED / VENDOR-REGISTERED",
      explanation: "The address uses a global assignment bit and its prefix has a MACLookup vendor record.",
      originalScore: 100,
      randomizedScore: 0,
      vendorFound,
    };
  }
  return {
    label: "GLOBAL BIT / VENDOR UNVERIFIED",
    explanation: "The global-assignment bit is clear, but MACLookup has no matching vendor record.",
    originalScore: 0,
    randomizedScore: 0,
    vendorFound,
  };
}

function renderMacAssessment(container, mac, data) {
  const result = getMacAssessment(mac, data);
  container.replaceChildren();
  container.hidden = false;
  container.classList.toggle("api-randomized", data.isRand === true);
  container.append(
    createTextElement("p", "assessment-label", result.label),
    createTextElement("p", "assessment-detail", result.explanation),
  );

  const scores = document.createElement("div");
  scores.className = "assessment-scores";
  scores.append(
    createTextElement("span", "assessment-score", `ORIGINAL SIGNAL ${result.originalScore}/100`),
    createTextElement("span", "assessment-score", `RANDOMIZED SIGNAL ${result.randomizedScore}/100`),
    createTextElement("span", "assessment-score", `VENDOR PREFIX ${result.vendorFound ? "VERIFIED" : "NOT VERIFIED"}`),
  );
  container.append(scores);

  if (data.company) {
    container.append(createTextElement("p", "assessment-vendor", `REGISTERED COMPANY / ${data.company}`));
  }
  container.append(createTextElement(
    "p",
    "assessment-caveat",
    "Signal scores are rule-based indicators, not probabilities or proof of device authenticity. MAC addresses can be spoofed.",
  ));
}

async function lookupMac(mac) {
  if (lookupInProgress) return;
  lookupInProgress = true;
  lookupButton.disabled = true;
  lookupButton.textContent = "SEARCHING…";
  input.setAttribute("aria-invalid", "false");

  try {
    const { data, status, ok } = await requestMacLookup(mac);
    if (!ok) {
      const message = typeof data.error === "string" ? data.error : data.error?.message;
      displayError(message || `The lookup service rejected the request (HTTP ${status}).`, data);
      return;
    }
    if (data.success === false) {
      const message = typeof data.error === "string" ? data.error : data.error?.message;
      displayError(message || "The lookup service could not complete the request.", data);
      return;
    }
    renderMacAssessment(assessment, mac, data);
    displayResult(data);
  } catch (error) {
    displayError(error instanceof Error ? error.message : "The lookup request failed. Check your connection and try again.");
  } finally {
    lookupInProgress = false;
    lookupButton.disabled = false;
    lookupButton.innerHTML = 'LOOK UP <span aria-hidden="true">→</span>';
  }
}

bulkForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (bulkInProgress) return;

  const entries = bulkInput.value.split(/[\r\n,;]+/).filter((entry) => entry.trim());
  const macs = entries.map(normalizeBulkMac);
  if (entries.length === 0 || macs.some((mac) => !mac)) {
    bulkStatus.textContent = "Enter valid 12-digit MAC addresses, separated by lines, commas, or semicolons.";
    bulkStatus.dataset.state = "error";
    bulkStatus.hidden = false;
    return;
  }

  const uniqueMacs = [...new Set(macs)];
  if (uniqueMacs.length > 25) {
    bulkStatus.textContent = "A bulk scan can contain no more than 25 unique MAC addresses.";
    bulkStatus.dataset.state = "error";
    bulkStatus.hidden = false;
    return;
  }

  bulkInProgress = true;
  bulkButton.disabled = true;
  bulkButton.textContent = "SCANNING ADDRESSES…";
  bulkStatus.textContent = `Scanning ${uniqueMacs.length} addresses at up to 25 requests per second.`;
  bulkStatus.dataset.state = "progress";
  bulkStatus.hidden = false;
  bulkSummary.hidden = true;
  bulkSummary.replaceChildren();
  bulkSummary.classList.remove("has-flagged");
  bulkResults.replaceChildren();

  const rows = uniqueMacs.map((mac) => {
    const row = document.createElement("article");
    row.className = "bulk-result";
    row.append(
      createTextElement("h4", "bulk-result-mac", mac),
      createTextElement("p", "bulk-result-state", "Waiting for lookup…"),
    );
    bulkResults.append(row);
    return { mac, row };
  });

  let failedLookups = 0;
  let successfulLookups = 0;
  const flaggedMacs = [];
  try {
    await Promise.all(rows.map(async ({ mac, row }) => {
      try {
        const { data, status, ok } = await requestMacLookup(mac);
        if (!ok || data.success === false) {
          failedLookups += 1;
          const message = typeof data.error === "string" ? data.error : data.error?.message;
          row.append(createTextElement(
            "p",
            "bulk-result-error",
            message || `Lookup failed (HTTP ${status}).`,
          ));
          row.querySelector(".bulk-result-state").textContent = "LOOKUP FAILED";
          return;
        }
        successfulLookups += 1;
        if (data.isRand === true) flaggedMacs.push(mac);
        row.querySelector(".bulk-result-state").textContent = "Lookup complete.";
        row.classList.toggle("api-randomized", data.isRand === true);
        const details = document.createElement("div");
        details.className = "bulk-assessment";
        renderMacAssessment(details, mac, data);
        row.append(details);
      } catch (error) {
        failedLookups += 1;
        row.querySelector(".bulk-result-state").textContent = "LOOKUP FAILED";
        row.append(createTextElement(
          "p",
          "bulk-result-error",
          error instanceof Error ? error.message : "The lookup request failed.",
        ));
      }
    }));
    bulkSummary.classList.toggle("has-flagged", flaggedMacs.length > 0);
    const metrics = document.createElement("div");
    metrics.className = "bulk-summary-metrics";
    [
      ["ADDRESSES SCANNED", successfulLookups],
      ["API-RANDOMIZED FLAGS", flaggedMacs.length],
      ["LOOKUP ERRORS", failedLookups],
    ].forEach(([label, count]) => {
      const metric = document.createElement("div");
      metric.className = "bulk-summary-metric";
      metric.append(
        createTextElement("span", "bulk-summary-label", label),
        createTextElement("strong", "bulk-summary-value", String(count)),
      );
      metrics.append(metric);
    });
    bulkSummary.replaceChildren(
      createTextElement("h3", "bulk-summary-title", "BULK SCAN SCORECARD"),
      metrics,
      createTextElement(
        "p",
        "bulk-summary-macs",
        flaggedMacs.length > 0
          ? `API-flagged randomized MACs: ${flaggedMacs.join(", ")}`
          : "No MAC addresses were flagged as randomized by the API.",
      ),
    );
    bulkSummary.hidden = false;
    bulkStatus.textContent = `Completed: ${successfulLookups} successful, ${failedLookups} failed.`;
    bulkStatus.dataset.state = failedLookups > 0 ? "error" : "success";
  } finally {
    bulkInProgress = false;
    bulkButton.disabled = false;
    bulkButton.innerHTML = 'SCAN ADDRESSES <span aria-hidden="true">→</span>';
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const mac = normalizeMac(input.value);
  if (!mac) {
    input.setAttribute("aria-invalid", "true");
    input.focus();
    inputHint.textContent = "Enter all 12 hexadecimal digits of the MAC address.";
    inputHint.dataset.state = "error";
    return;
  }

  input.value = mac;
  inputHint.textContent = "Type the 12 hexadecimal digits; colons are added automatically.";
  inputHint.dataset.state = "";
  lookupMac(mac);
});

input.addEventListener("beforeinput", (event) => {
  if (event.inputType !== "deleteContentBackward" && event.inputType !== "deleteContentForward") return;
  const start = input.selectionStart;
  if (start === null || start !== input.selectionEnd) return;

  const backward = event.inputType === "deleteContentBackward";
  const separatorIndex = backward ? start - 1 : start;
  if (input.value[separatorIndex] !== ":") return;

  const digitsBeforeSeparator = input.value.slice(0, separatorIndex).replace(/[^0-9A-F]/gi, "").length;
  const compact = input.value.replace(/[^0-9A-F]/gi, "");
  const deleteIndex = backward ? digitsBeforeSeparator - 1 : digitsBeforeSeparator;
  if (deleteIndex < 0 || deleteIndex >= compact.length) return;

  event.preventDefault();
  const updated = compact.slice(0, deleteIndex) + compact.slice(deleteIndex + 1);
  input.value = formatMacInput(updated);
  const cursorDigits = backward ? digitsBeforeSeparator - 1 : digitsBeforeSeparator;
  const cursor = cursorPositionForHexCount(input.value, Math.min(cursorDigits, updated.length));
  input.setSelectionRange(cursor, cursor);
  input.setAttribute("aria-invalid", "false");
  inputHint.textContent = "Type the 12 hexadecimal digits; colons are added automatically.";
  inputHint.dataset.state = "";
});

input.addEventListener("input", () => {
  applyMacInputFormat();
  input.setAttribute("aria-invalid", "false");
  inputHint.textContent = "Type the 12 hexadecimal digits; colons are added automatically.";
  inputHint.dataset.state = "";
});

function activateAppTab(activeIndex) {
  appTabs.forEach((tab, index) => {
    const active = index === activeIndex;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    appPanels[index].hidden = !active;
  });
  document.body.classList.toggle("soc-mode", activeIndex === 1);
  document.body.classList.toggle("socsee-mode", activeIndex === 2);
  document.body.classList.toggle("pscan-mode", activeIndex === 3);
  const activeBrandName = ["MACDEV", "SOC NEPUER", "SOCSee", "PSCAN"][activeIndex];
  brandName.textContent = activeBrandName;
  brand.setAttribute("aria-label", `${activeBrandName} home`);
  if (activeIndex === 1 && !socConstructionDialog.open) socConstructionDialog.showModal();
}

appTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => activateAppTab(index));
  tab.addEventListener("keydown", (event) => {
    let nextIndex;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % appTabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index + appTabs.length - 1) % appTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = appTabs.length - 1;
    else return;

    event.preventDefault();
    appTabs[nextIndex].focus();
    activateAppTab(nextIndex);
  });
});

function displayPortScanResult(message, data, isError = false) {
  pscanStatus.textContent = message;
  pscanStatus.hidden = false;
  pscanStatus.dataset.state = isError ? "error" : "success";
  pscanResponseHeading.hidden = data === undefined;
  pscanResponse.textContent = data === undefined ? "" : JSON.stringify(data, null, 2);
  pscanResponse.hidden = data === undefined;
}

function portScanErrorMessage(data, status) {
  const error = data?.error;
  if (typeof error === "string") return error;
  if (typeof error?.message === "string") return error.message;
  if (typeof error?.code === "string") return `${error.code}: ${error.message || "request rejected"}`;
  return `The port scan service rejected the request (HTTP ${status}).`;
}

async function requestPortScan(scanType, method) {
  const response = await fetch(`/api/portscan/v1/${scanType}`, { method });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`The port scan service returned unreadable data (HTTP ${response.status}).`);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("The port scan service returned an invalid response.");
  }
  return { data, response };
}

function portScanProgressMessage(data) {
  if (data.status === "queued") {
    const position = Number.isInteger(data.queue_position) ? ` Queue position: ${data.queue_position}.` : "";
    return `Scan queued for ${data.ip || "the server's public IP"}.${position}`;
  }
  if (data.status === "running") {
    const progress = Number.isInteger(data.chunks_complete) && Number.isInteger(data.total_chunks)
      ? ` ${data.chunks_complete}/${data.total_chunks} chunks complete.`
      : "";
    return `Scanning ${data.ip || "the server's public IP"}…${progress}`;
  }
  return `Scan status: ${data.status}.`;
}

async function pollPortScan(scanType, initialData, scanStartedAt) {
  let data = initialData;
  const knownStatuses = ["queued", "running", "complete", "failed", "none"];
  const terminalStatuses = ["complete", "failed", "none"];
  if (!knownStatuses.includes(data.status)) {
    throw new Error("The port scan service returned an invalid scan status.");
  }

  while (!terminalStatuses.includes(data.status)) {
    if (Date.now() - scanStartedAt >= 15 * 60 * 1000) {
      throw new Error("Polling timed out. The scan may still be running; starting the same scan again will attach to it.");
    }

    displayPortScanResult(portScanProgressMessage(data));
    await delay(5000);
    const { data: nextData, response } = await requestPortScan(scanType, "GET");
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("retry-after"));
      await delay(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000);
      continue;
    }
    if (!response.ok) throw new Error(portScanErrorMessage(nextData, response.status));
    if (!knownStatuses.includes(nextData.status)) {
      throw new Error("The port scan service returned an invalid scan status.");
    }
    data = nextData;
  }

  return data;
}

pscanForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (pscanInProgress) return;
  if (!pscanConfirm.checked) {
    displayPortScanResult("Confirm that you own or administer the server's public IP before starting a scan.", undefined, true);
    pscanConfirm.focus();
    return;
  }

  const scanType = pscanType.value;
  if (!["fast", "deep"].includes(scanType)) {
    displayPortScanResult("Choose a supported scan depth.", undefined, true);
    return;
  }

  pscanInProgress = true;
  pscanSubmit.disabled = true;
  pscanSubmit.textContent = "STARTING SELF-SCAN…";
  pscanResponseHeading.hidden = true;
  pscanResponse.hidden = true;
  const scanStartedAt = Date.now();

  try {
    displayPortScanResult(`Submitting ${scanType} scan for this server's public IP…`);
    const { data: startData, response: startResponse } = await requestPortScan(scanType, "POST");
    if (!startResponse.ok) throw new Error(portScanErrorMessage(startData, startResponse.status));
    if (!["queued", "running", "complete", "failed", "none"].includes(startData.status)) {
      throw new Error("The port scan service returned an invalid scan status.");
    }

    const result = await pollPortScan(scanType, startData, scanStartedAt);
    if (result.status === "complete") {
      const duration = Number.isFinite(result.duration_ms) ? `${result.duration_ms} ms` : "an unknown duration";
      displayPortScanResult(
        `Scan complete for ${result.ip || "the server's public IP"} in ${duration}.`,
        result,
      );
    } else if (result.status === "failed") {
      displayPortScanResult(
        `Scan failed: ${result.fail_reason || "the service did not complete it."}`,
        result,
        true,
      );
    } else {
      displayPortScanResult("No active scan was found for this server.", result, true);
    }
  } catch (error) {
    displayPortScanResult(
      error instanceof Error ? error.message : "The port scan request failed.",
      undefined,
      true,
    );
  } finally {
    pscanInProgress = false;
    pscanSubmit.disabled = false;
    pscanSubmit.innerHTML = 'START SELF-SCAN <span aria-hidden="true">→</span>';
  }
});

const vtOperationOptions = {
  "file-scan": {
    label: "FILE TO SCAN",
    hint: "Choose a file up to 32 MiB. Larger files are not supported.",
    button: "SCAN FILE",
  },
  "file-report": {
    label: "FILE HASH (MD5, SHA-1, OR SHA-256)",
    hint: "Enter a 32-, 40-, or 64-character hexadecimal file hash.",
    button: "LOOK UP HASH",
  },
  "url-scan": {
    label: "LINK TO SCAN",
    hint: "Enter the complete link, including http:// or https://.",
    button: "SCAN LINK",
  },
  "url-report": {
    label: "LINK TO CHECK",
    hint: "Enter the complete link, including http:// or https://.",
    button: "CHECK LINK",
  },
  "domain-report": {
    label: "DOMAIN",
    hint: "Enter a domain name only, such as example.com.",
    button: "CHECK DOMAIN",
  },
  "ip-report": {
    label: "IP ADDRESS",
    hint: "Enter an IPv4 or IPv6 address.",
    button: "CHECK IP ADDRESS",
  },
};

function updateVirusTotalForm() {
  const operation = vtOperationOptions[vtOperation.value];
  const isFileScan = vtOperation.value === "file-scan";
  vtValueLabel.textContent = operation.label;
  vtValueLabel.htmlFor = isFileScan ? "vt-file" : "vt-value";
  vtValue.hidden = isFileScan;
  vtValue.required = !isFileScan;
  vtValue.setAttribute("aria-describedby", "vt-value-hint");
  vtFile.hidden = !isFileScan;
  vtFile.required = isFileScan;
  vtFile.setAttribute("aria-describedby", "vt-value-hint");
  vtValueHint.textContent = operation.hint;
  vtSubmit.innerHTML = `${operation.button} <span aria-hidden="true">→</span>`;
}

function encodeVirusTotalUrlId(url) {
  const bytes = new TextEncoder().encode(url);
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function validateVirusTotalValue(operation, value) {
  const trimmed = value.trim();
  if (operation === "file-report" && !/^(?:[a-f\d]{32}|[a-f\d]{40}|[a-f\d]{64})$/i.test(trimmed)) {
    throw new Error("Enter a valid MD5, SHA-1, or SHA-256 hash.");
  }

  if (operation === "url-scan" || operation === "url-report") {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error("Enter a complete, valid URL starting with http:// or https://.");
    }
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
      throw new Error("Only complete HTTP and HTTPS URLs can be submitted.");
    }
  }

  if (operation === "domain-report") {
    const validDomain = /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;
    if (!validDomain.test(trimmed)) throw new Error("Enter a valid domain name without a scheme or path.");
  }

  if (operation === "ip-report") {
    const isIpv4 = trimmed.split(".").length === 4
      && trimmed.split(".").every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
    let isIpv6 = false;
    if (!isIpv4 && trimmed.includes(":")) {
      try {
        isIpv6 = new URL(`http://[${trimmed}]/`).hostname !== "";
      } catch {
        isIpv6 = false;
      }
    }
    if (!isIpv4 && !isIpv6) throw new Error("Enter a valid IPv4 or IPv6 address.");
  }

  return trimmed;
}

function buildVirusTotalRequest(operation, value, file) {
  if (operation === "file-scan") {
    if (!file) throw new Error("Choose a file to scan.");
    if (file.size > 32 * 1024 * 1024) throw new Error("The public file-scan endpoint accepts files up to 32 MiB.");
    const body = new FormData();
    body.append("file", file);
    return { path: "/files", method: "POST", body };
  }

  if (operation === "url-scan") {
    const url = validateVirusTotalValue(operation, value);
    return { path: "/urls", method: "POST", body: new URLSearchParams({ url }) };
  }

  if (operation === "file-report") {
    return { path: `/files/${encodeURIComponent(validateVirusTotalValue(operation, value))}`, method: "GET" };
  }
  if (operation === "url-report") {
    return { path: `/urls/${encodeVirusTotalUrlId(validateVirusTotalValue(operation, value))}`, method: "GET" };
  }
  if (operation === "domain-report") {
    return { path: `/domains/${encodeURIComponent(validateVirusTotalValue(operation, value))}`, method: "GET" };
  }
  if (operation === "ip-report") {
    return { path: `/ip_addresses/${encodeURIComponent(validateVirusTotalValue(operation, value))}`, method: "GET" };
  }

  throw new Error("Choose a supported SOCSee action.");
}

function displayVirusTotalResult(message, data, isError = false) {
  vtStatus.textContent = message;
  vtStatus.hidden = false;
  vtStatus.dataset.state = isError ? "error" : "success";
  vtResponseHeading.hidden = data === undefined;
  vtResponse.textContent = data === undefined ? "" : JSON.stringify(data, null, 2);
  vtResponse.hidden = data === undefined;
}

vtOperation.addEventListener("change", updateVirusTotalForm);

vtForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (vtRequestInProgress) return;

  const apiKey = vtApiKey.value.trim();
  if (!apiKey) {
    displayVirusTotalResult("Enter your API key to continue.", undefined, true);
    vtApiKey.focus();
    return;
  }

  let request;
  try {
    request = buildVirusTotalRequest(vtOperation.value, vtValue.value, vtFile.files[0]);
  } catch (error) {
    displayVirusTotalResult(error instanceof Error ? error.message : "Check the submitted value and try again.", undefined, true);
    return;
  }

  vtRequestInProgress = true;
  vtSubmit.disabled = true;
  vtSubmit.textContent = "CONTACTING SOCSEE…";
  displayVirusTotalResult("Request in progress…", undefined);

  try {
    const response = await fetch(`/api/virustotal${request.path}`, {
      method: request.method,
      headers: { "x-apikey": apiKey },
      body: request.body,
    });
    const responseText = await response.text();
    let data;
    try {
      data = responseText ? JSON.parse(responseText) : {};
    } catch {
      throw new Error(`The analysis service returned an unreadable response (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      const detail = data?.error?.message || data?.errors?.[0]?.detail;
      const message = detail
        ? `Analysis service error (HTTP ${response.status}): ${detail}`
        : `The analysis service rejected the request (HTTP ${response.status}). Check your API key, quotas, and endpoint permissions.`;
      displayVirusTotalResult(message, data, true);
      return;
    }

    const message = request.method === "POST"
      ? "Sent for analysis. The service returns an analysis ID; results may take time to become available."
      : "Report retrieved successfully.";
    displayVirusTotalResult(message, data);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown network error.";
    displayVirusTotalResult(
      `Could not reach SOCSee's local service. Start the site with node server.js and try again. Details: ${detail}`,
      undefined,
      true,
    );
  } finally {
    vtRequestInProgress = false;
    vtSubmit.disabled = false;
    updateVirusTotalForm();
  }
});

updateVirusTotalForm();

function startMatrixRain() {
  const canvas = document.querySelector("#matrix-rain");
  const context = canvas?.getContext("2d");
  if (!context || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  const fontSize = 16;
  const glyphs = "0123456789ABCDEF";
  let width = 0;
  let height = 0;
  let drops = [];
  let frameId;
  let lastFrame = 0;

  function resize() {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    drops = Array.from(
      { length: Math.ceil(width / fontSize) },
      () => Math.floor(Math.random() * (height / fontSize)),
    );
  }

  function draw(timestamp = 0) {
    if (document.hidden) return;
    if (timestamp - lastFrame >= 80) {
      const socMode = document.body.classList.contains("soc-mode");
      const socseeMode = document.body.classList.contains("socsee-mode");
      const pscanMode = document.body.classList.contains("pscan-mode");
      context.fillStyle = socMode
        ? "rgba(8, 2, 2, 0.14)"
        : (socseeMode
          ? "rgba(2, 5, 12, 0.14)"
          : (pscanMode ? "rgba(9, 3, 14, 0.14)" : "rgba(2, 8, 4, 0.14)"));
      context.fillRect(0, 0, width, height);
      context.font = `${fontSize}px "DM Mono", monospace`;
      drops.forEach((row, column) => {
        const glyph = glyphs[Math.floor(Math.random() * glyphs.length)];
        context.fillStyle = socMode
          ? (Math.random() > 0.985 ? "#ffe0e0" : "rgba(255, 65, 65, 0.72)")
          : (socseeMode
            ? (Math.random() > 0.985 ? "#e1f1ff" : "rgba(58, 158, 255, 0.72)")
            : (pscanMode
              ? (Math.random() > 0.985 ? "#f5e1ff" : "rgba(187, 105, 255, 0.72)")
              : (Math.random() > 0.985 ? "#d8ffe3" : "rgba(43, 255, 112, 0.72)")));
        context.fillText(glyph, column * fontSize, row * fontSize);
      });
      drops.forEach((row, column) => {
        drops[column] = row * fontSize > height && Math.random() > 0.975 ? 0 : row + 1;
      });
      lastFrame = timestamp;
    }
    frameId = window.requestAnimationFrame(draw);
  }

  resize();
  frameId = window.requestAnimationFrame(draw);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      window.cancelAnimationFrame(frameId);
    } else {
      frameId = window.requestAnimationFrame(draw);
    }
  });
}

function startBootScreen() {
  const bootScreen = document.querySelector("#boot-screen");
  if (!bootScreen) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    bootScreen.remove();
    return;
  }

  window.setTimeout(() => {
    bootScreen.classList.add("is-dismissed");
    bootScreen.setAttribute("aria-hidden", "true");
    bootScreen.inert = true;
    window.setTimeout(() => {
      bootScreen.hidden = true;
    }, 500);
  }, 4500);
}

startMatrixRain();
startBootScreen();
