const form = document.querySelector("#lookup-form");
const input = document.querySelector("#mac-input");
const inputHint = document.querySelector("#input-hint");
const lookupButton = document.querySelector("#lookup-button");
const appTabs = [document.querySelector("#lookup-tab"), document.querySelector("#soc-tab")];
const appPanels = [document.querySelector("#lookup-view"), document.querySelector("#soc-view")];
const brand = document.querySelector(".brand");
const brandName = document.querySelector("#brand-name");
const resultError = document.querySelector("#result-error");
const rawResponseHeading = document.querySelector("#raw-response-heading");
const rawResponse = document.querySelector("#raw-response");

let lookupInProgress = false;
let lookupRequestId = 0;

function normalizeMac(value) {
  const text = value.trim().toUpperCase();
  const macPattern = /(?:^|[^0-9A-F])([0-9A-F]{2}(?:[:-\s][0-9A-F]{2}){5}|[0-9A-F]{4}(?:\.[0-9A-F]{4}){2}|[0-9A-F]{12})(?![0-9A-F])/;
  const match = text.match(macPattern);
  if (!match) return null;

  const compact = match[1].replace(/[^0-9A-F]/g, "");
  if (compact.length !== 12 || /^0{12}$/.test(compact) || /^F{12}$/.test(compact)) return null;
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
  rawResponseHeading.hidden = false;
  rawResponse.textContent = JSON.stringify(data, null, 2);
  rawResponse.hidden = false;
}

function displayError(message, responseData) {
  resultError.textContent = message;
  resultError.hidden = false;
  if (responseData !== undefined) {
    rawResponseHeading.hidden = false;
    rawResponse.textContent = JSON.stringify(responseData, null, 2);
    rawResponse.hidden = false;
  } else {
    rawResponseHeading.hidden = true;
    rawResponse.textContent = "";
    rawResponse.hidden = true;
  }
}

function requestMacLookup(mac) {
  return new Promise((resolve, reject) => {
    const callbackName = `macdevLookupCallback${++lookupRequestId}`;
    const script = document.createElement("script");
    let timeoutId;

    const cleanup = () => {
      clearTimeout(timeoutId);
      delete window[callbackName];
      script.remove();
    };

    window[callbackName] = (data) => {
      cleanup();
      resolve(data);
    };
    script.onerror = () => {
      cleanup();
      reject(new Error("Could not reach the lookup service. Check your connection and try again."));
    };
    timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error("The lookup service timed out. Please try again."));
    }, 15000);
    script.src = `https://api.maclookup.app/v2/macs/${encodeURIComponent(mac)}?format=jsonp&callback=${callbackName}`;
    document.head.append(script);
  });
}

async function lookupMac(mac) {
  if (lookupInProgress) return;
  lookupInProgress = true;
  lookupButton.disabled = true;
  lookupButton.textContent = "SEARCHING…";
  input.setAttribute("aria-invalid", "false");

  try {
    const data = await requestMacLookup(mac);
    if (typeof data !== "object" || data === null) throw new Error("The lookup service returned an invalid response.");
    if (data.success === false) {
      displayError(data.error || "The lookup service could not complete the request.", data);
      return;
    }
    displayResult(data);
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
  const activeBrandName = activeIndex === 1 ? "SOC NEPUER" : "MACDEV";
  brandName.textContent = activeBrandName;
  brand.setAttribute("aria-label", `${activeBrandName} home`);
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
      context.fillStyle = socMode ? "rgba(8, 2, 2, 0.14)" : "rgba(2, 8, 4, 0.14)";
      context.fillRect(0, 0, width, height);
      context.font = `${fontSize}px "DM Mono", monospace`;
      drops.forEach((row, column) => {
        const glyph = glyphs[Math.floor(Math.random() * glyphs.length)];
        context.fillStyle = socMode
          ? (Math.random() > 0.985 ? "#ffe0e0" : "rgba(255, 65, 65, 0.72)")
          : (Math.random() > 0.985 ? "#d8ffe3" : "rgba(43, 255, 112, 0.72)");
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
