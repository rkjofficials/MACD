const form = document.querySelector("#lookup-form");
const input = document.querySelector("#mac-input");
const lookupButton = document.querySelector("#lookup-button");
const cameraButton = document.querySelector("#camera-button");
const scanStatus = document.querySelector("#scan-status");
const readerPlaceholder = document.querySelector("#reader-placeholder");
const emptyState = document.querySelector("#empty-state");
const resultCard = document.querySelector("#result-card");
const resultCompany = document.querySelector("#result-company");
const resultBadge = document.querySelector("#result-badge");
const resultMac = document.querySelector("#result-mac");
const resultGrid = document.querySelector("#result-grid");

let scanner;
let scannerRunning = false;
let scannerStarting = false;
let lookupInProgress = false;
let pendingDetectedMac;

function normalizeMac(value) {
  const text = value.trim().toUpperCase();
  const macPattern = /(?:^|[^0-9A-F])([0-9A-F]{2}(?:[:-][0-9A-F]{2}){5}|[0-9A-F]{4}(?:\.[0-9A-F]{4}){2}|[0-9A-F]{12})(?![0-9A-F])/;
  const match = text.match(macPattern);
  if (!match) return null;

  const compact = match[1].replace(/[^0-9A-F]/g, "");
  if (compact.length !== 12 || /^0{12}$/.test(compact) || /^F{12}$/.test(compact)) return null;
  return compact.match(/.{2}/g).join(":");
}

function setScanStatus(message, state = "") {
  scanStatus.textContent = message;
  scanStatus.dataset.state = state;
}

function appendResultField(label, value) {
  const cell = document.createElement("div");
  const term = document.createElement("dt");
  const description = document.createElement("dd");
  term.textContent = label;
  description.textContent = value || "—";
  cell.append(term, description);
  resultGrid.append(cell);
}

function displayResult(data, mac) {
  const found = data.found === true;
  const fields = [
    ["MAC prefix", data.macPrefix],
    ["Country", data.country],
    ["Registered address", data.address],
    ["Block start", data.blockStart],
    ["Block end", data.blockEnd],
    ["Block size", data.blockSize == null ? "" : Number(data.blockSize).toLocaleString()],
    ["Block type", data.blockType],
    ["Last updated", data.updated],
  ];

  resultCompany.textContent = data.company || (found ? "Manufacturer not provided" : "No manufacturer found");
  resultBadge.textContent = found ? "MATCH FOUND" : "NO MATCH";
  resultBadge.dataset.found = String(found);
  resultMac.textContent = mac;
  resultGrid.replaceChildren();
  fields.forEach(([label, value]) => appendResultField(label, value == null ? "" : String(value)));
  emptyState.hidden = true;
  resultCard.hidden = false;
}

function displayError(message) {
  resultCompany.textContent = "Lookup unavailable";
  resultBadge.textContent = "REQUEST ERROR";
  resultBadge.dataset.found = "false";
  resultMac.textContent = message;
  resultGrid.replaceChildren();
  emptyState.hidden = true;
  resultCard.hidden = false;
}

async function lookupMac(mac) {
  if (lookupInProgress) return;
  lookupInProgress = true;
  lookupButton.disabled = true;
  lookupButton.textContent = "SEARCHING…";
  input.setAttribute("aria-invalid", "false");

  try {
    const response = await fetch(`https://api.maclookup.app/v2/macs/${encodeURIComponent(mac)}`);
    if (!response.ok) throw new Error(`The lookup service returned HTTP ${response.status}.`);
    const data = await response.json();
    if (typeof data !== "object" || data === null) throw new Error("The lookup service returned an invalid response.");
    displayResult(data, mac);
  } catch (error) {
    displayError(error instanceof Error ? error.message : "The lookup request failed. Check your connection and try again.");
  } finally {
    lookupInProgress = false;
    lookupButton.disabled = false;
    lookupButton.innerHTML = 'LOOK UP <span aria-hidden="true">→</span>';
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const mac = normalizeMac(input.value);
  if (!mac) {
    input.setAttribute("aria-invalid", "true");
    input.focus();
    setScanStatus("Enter a valid 12-digit MAC address.", "error");
    return;
  }

  input.value = mac;
  setScanStatus("Address ready for manufacturer lookup.");
  lookupMac(mac);
});

async function stopScanner() {
  if (!scannerRunning || !scanner) return;
  scannerRunning = false;
  try {
    await scanner.stop();
    scanner.clear();
  } catch (error) {
    setScanStatus(error instanceof Error ? `Could not stop camera: ${error.message}` : "Could not stop the camera.", "error");
  }
  cameraButton.textContent = "Start camera scan ↗";
  readerPlaceholder.classList.remove("is-hidden");
}

async function startScanner() {
  if (!window.Html5Qrcode) {
    setScanStatus("Camera scanner failed to load. Enter the MAC address manually.", "error");
    return;
  }

  if (!scanner) scanner = new Html5Qrcode("reader");
  cameraButton.disabled = true;
  scannerStarting = true;
  setScanStatus("Requesting camera access…");

  try {
    await scanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 220, height: 140 }, aspectRatio: 1.5 },
      async (decodedText) => {
        const mac = normalizeMac(decodedText);
        if (!mac) {
          setScanStatus("Code detected, but it does not contain a valid MAC address.", "error");
          return;
        }

        if (!scannerRunning && scannerStarting) {
          pendingDetectedMac = mac;
          return;
        }
        if (!scannerRunning) return;
        await handleDetectedMac(mac);
      },
    );
    scannerStarting = false;
    scannerRunning = true;
    readerPlaceholder.classList.add("is-hidden");
    cameraButton.textContent = "Stop camera scan";
    setScanStatus("Camera active. Center a QR code or barcode containing a MAC address.", "active");
    if (pendingDetectedMac) {
      const mac = pendingDetectedMac;
      pendingDetectedMac = undefined;
      await handleDetectedMac(mac);
    }
  } catch (error) {
    scannerStarting = false;
    scannerRunning = false;
    pendingDetectedMac = undefined;
    setScanStatus(error instanceof Error ? `Camera unavailable: ${error.message}` : "Camera unavailable. Check permission and try again.", "error");
  } finally {
    cameraButton.disabled = false;
  }
}

async function handleDetectedMac(mac) {
  input.value = mac;
  setScanStatus(`Detected ${mac}. Looking it up…`, "active");
  await stopScanner();
  lookupMac(mac);
}

cameraButton.addEventListener("click", () => {
  if (scannerRunning) stopScanner();
  else startScanner();
});

input.addEventListener("input", () => {
  input.setAttribute("aria-invalid", "false");
});

window.addEventListener("pagehide", () => {
  if (scannerRunning && scanner) scanner.stop();
});
