const demo = document.querySelector("#demo iframe");
const tryTicket = document.querySelector("#try");
demo.hidden = tryTicket.hidden = document.querySelector(".hint").hidden = false;
tryTicket.addEventListener("click", () => {
  demo.scrollIntoView({ block: "center" });
  // The sandbox has an opaque origin. Only send a fixed command, never visitor content.
  demo.contentWindow.postMessage("try-note", "*");
});

const steps = [...document.querySelectorAll(".steps button")];
const screens = [...document.querySelectorAll(".screens figure")];
const sizeButtons = document.querySelectorAll(".switch button");
const picker = document.querySelector(".chooser select");
const [previous, next] = document.querySelectorAll(".chooser button");

function selectScreen(index) {
  picker.selectedIndex = index;
  steps.forEach((step, i) => {
    step.setAttribute("aria-pressed", String(i === index));
    screens[i].hidden = i !== index;
  });
}
steps.forEach((step, index) => step.onclick = () => selectScreen(index));
picker.onchange = () => selectScreen(picker.selectedIndex);
previous.onclick = () => selectScreen((picker.selectedIndex + steps.length - 1) % steps.length);
next.onclick = () => selectScreen((picker.selectedIndex + 1) % steps.length);

function selectSize(size) {
  document.querySelector(".tour").dataset.size = size;
  for (const button of sizeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.size === size));
  }
  for (const screen of screens) {
    const source = screen.querySelector("source");
    source.media = size === "mobile" ? "all" : "not all";
    const link = screen.querySelector("a");
    link.href = size === "mobile" ? source.srcset : screen.querySelector("img").src;
    link.dataset.lightboxSrc = link.href;
  }
}
for (const button of sizeButtons) button.onclick = () => selectSize(button.dataset.size);
selectScreen(0);
selectSize(matchMedia("(max-width: 600px)").matches ? "mobile" : "desktop");
for (const controls of document.querySelectorAll(".switch, .steps, .chooser")) controls.hidden = false;
