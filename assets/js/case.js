/* Case-page hydration: schematic, simulator, theme and copy buttons. */

import { initSchematic } from "./schematic-engine.js";
import { initSimulator } from "./simulators.js";

const THEME_KEY = "tc-portfolio-theme";
const themeMeta = document.querySelector('meta[name="theme-color"]');

function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

function setTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch (error) {
    /* ignore */
  }
  document.querySelectorAll("[data-theme-label]").forEach((label) => {
    label.textContent = next.toUpperCase();
  });
  themeMeta?.setAttribute("content", next === "light" ? "#f8f9fa" : "#0b0d10");
}

function initTheme() {
  setTheme(currentTheme());
  document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", () => setTheme(currentTheme() === "dark" ? "light" : "dark"));
  });
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const scratch = document.createElement("textarea");
  scratch.value = text;
  scratch.setAttribute("readonly", "readonly");
  scratch.style.position = "fixed";
  scratch.style.opacity = "0";
  document.body.append(scratch);
  scratch.select();
  const ok = document.execCommand("copy");
  scratch.remove();
  if (!ok) throw new Error("Copy command was rejected");
}

function initCopyButtons() {
  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const target = document.getElementById(button.dataset.copyTarget);
      if (!target) return;
      const previous = button.textContent;
      try {
        await copyText(target.textContent || "");
        button.textContent = "Copied";
        button.classList.add("is-copied");
      } catch (error) {
        button.textContent = "Select + copy";
      }
      window.setTimeout(() => {
        button.textContent = previous;
        button.classList.remove("is-copied");
      }, 1600);
    });
  });
}

function initCasePage() {
  initTheme();
  initCopyButtons();
  const dataNode = document.getElementById("case-data");
  if (!dataNode) return;

  let caseData;
  try {
    caseData = JSON.parse(dataNode.textContent || "");
  } catch (error) {
    console.error("Case data could not be parsed.", error);
    return;
  }

  const schematicRoot = document.querySelector("[data-schematic-app]");
  if (schematicRoot && caseData.schematic) {
    try {
      initSchematic(schematicRoot, caseData);
    } catch (error) {
      console.error("Schematic failed to initialise.", error);
      schematicRoot.innerHTML = '<div class="noscript-panel">The interactive schematic could not be initialised. The narrative and artifacts remain available.</div>';
    }
  }

  const simulatorRoot = document.querySelector("[data-simulator-app]");
  if (simulatorRoot && caseData.simulator) {
    try {
      initSimulator(simulatorRoot, caseData);
    } catch (error) {
      console.error("Simulator failed to initialise.", error);
      simulatorRoot.innerHTML = '<div class="noscript-panel">The interactive lab could not be initialised. The narrative, decisions and artifacts remain available.</div>';
    }
  }
}

initCasePage();
