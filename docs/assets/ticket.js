// A deliberately small, in-memory example. No API, storage, or outbound messages.
const find = selector => document.querySelector(selector);
const title = find("#title");
const rename = find("#rename");
const input = rename.querySelector("input");
const note = find("#note");
const body = find("#body");
const time = find("#time");
const minutes = time.querySelector("[type=number]");
const filter = find("#filter");
const activity = find("ol");
const details = find("#details");
const tools = document.querySelectorAll(".tools button");
const originalTitle = title.querySelector("span").textContent;
const originalEntries = [...activity.children];
const initialMinutes = 35;
let total = initialMinutes;

function filterActivity() {
  for (const item of activity.children) {
    item.hidden = filter.value !== "all" && filter.value !== item.dataset.kind;
  }
  find("#empty").hidden = Boolean(activity.querySelector("li:not([hidden])"));
  activity.scrollTop = 0;
}
filter.addEventListener("change", filterActivity);

function record(kind, label, text) {
  const item = document.createElement("li");
  item.dataset.kind = kind;
  const icon = { note: "lock", time: "clock", change: "edit" }[kind];
  item.innerHTML = '<i><svg><use href="#' + icon + '"/></svg></i>' +
    '<div class="meta"><b>You</b><em></em><time>Just now</time></div><p></p>';
  item.querySelector("em").textContent = label;
  item.querySelector("p").textContent = text;
  activity.prepend(item);
  filter.value = "all";
  filterActivity();
  find("#notice").textContent = label + ". " + text;
}

function editTitle(editing) {
  title.hidden = editing;
  rename.hidden = !editing;
  if (editing) {
    input.value = title.querySelector("span").textContent;
    input.select();
  } else title.focus();
}
title.onclick = () => editTitle(true);
find("#cancel").onclick = () => editTitle(false);
rename.onsubmit = event => {
  event.preventDefault();
  const value = input.value.trim();
  if (!value) return input.focus();
  const display = title.querySelector("span");
  if (value !== display.textContent) {
    display.textContent = value;
    record("change", "Renamed ticket", value);
  }
  editTitle(false);
};

// Keep the forms mounted when switching tools so both drafts survive.
function showPanel(id) {
  for (const tool of tools) {
    const panel = document.getElementById(tool.getAttribute("aria-controls"));
    const open = id === panel.id;
    tool.setAttribute("aria-expanded", String(open));
    if (panel === details) details.classList.toggle("open", open);
    else panel.hidden = !open;
    if (open) panel.querySelector("textarea, input, summary, select").focus();
  }
}
function closePanel() {
  const current = find('.tools [aria-expanded="true"]');
  showPanel(null);
  current?.focus();
}
for (const tool of tools) {
  tool.onclick = () => tool.getAttribute("aria-expanded") === "true"
    ? closePanel() : showPanel(tool.getAttribute("aria-controls"));
}
for (const close of document.querySelectorAll(".close")) close.onclick = closePanel;
window.addEventListener("message", event => {
  if (event.source === parent && event.data === "try-note") showPanel("note");
});
window.addEventListener("keydown", event => {
  if (event.key === "Escape" && !owners.open) {
    if (!rename.hidden) editTitle(false);
    else closePanel();
  }
});

note.onsubmit = event => {
  event.preventDefault();
  if (!body.value.trim()) return body.focus();
  record("note", "Internal note", body.value.trim());
  body.value = "";
  closePanel();
};
body.onkeydown = event => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    note.requestSubmit();
  }
};

const format = n => [n >= 60 && Math.floor(n / 60) + "h", n % 60 && n % 60 + "m"].filter(Boolean).join(" ");
const presets = time.querySelectorAll(".presets button");
function reviewTime() {
  const duration = minutes.valueAsNumber;
  const submit = time.querySelector(".primary");
  submit.disabled = !minutes.validity.valid;
  submit.textContent = submit.disabled ? "Log time" : "Log " + format(duration);
  for (const preset of presets) preset.setAttribute("aria-pressed", String(preset.textContent === format(duration)));
}
for (const preset of presets) {
  preset.onclick = () => {
    minutes.value = parseInt(preset.textContent, 10) * (preset.textContent.endsWith("h") ? 60 : 1);
    reviewTime();
  };
}
minutes.oninput = reviewTime;
reviewTime();
time.onsubmit = event => {
  event.preventDefault();
  const duration = minutes.valueAsNumber;
  total += duration;
  find("#total").textContent = format(total);
  record("time", format(duration), time.querySelector("[type=text]").value.trim() || "Logged time");
  time.reset();
  reviewTime();
  closePanel();
};

const owners = find("#owners");
const choices = [...owners.querySelectorAll(":scope > button")];
const selectedOwner = find("#selected-owner");
function selectOwner(choice) {
  for (const option of choices) option.setAttribute("aria-pressed", String(option === choice));
  selectedOwner.replaceChildren(choice.firstElementChild.cloneNode(), choice.querySelector("span").cloneNode(true));
}
find("#assign").onclick = () => {
  owners.showModal();
  owners.querySelector('[aria-pressed="true"]').focus();
};
find("#dismiss").onclick = () => owners.close();
for (const choice of choices) {
  choice.onclick = () => {
    if (choice.getAttribute("aria-pressed") !== "true") {
      selectOwner(choice);
      record("change", "Assignee", selectedOwner.querySelector("span").textContent);
    }
    owners.close();
  };
}
selectOwner(choices[0]);

details.onchange = ({ target }) => {
  if (target.matches("select")) {
    record("change", target.dataset.field, target.value);
  } else {
    record("change", target.checked ? "Completed" : "Reopened", target.parentElement.textContent);
  }
};
// Reset in place. Reloading a frame can restore changed controls from form history.
find("#reset").onclick = () => {
  showPanel(null);
  title.querySelector("span").textContent = originalTitle;
  if (!rename.hidden) editTitle(false);
  for (const form of document.forms) form.reset();
  for (const select of details.querySelectorAll("select")) {
    select.selectedIndex = Math.max(0, [...select.options].findIndex(option => option.defaultSelected));
  }
  for (const box of details.querySelectorAll("input")) box.checked = box.defaultChecked;
  selectOwner(choices[0]);
  find("#files details").open = false;
  total = initialMinutes;
  find("#total").textContent = format(total);
  reviewTime();
  activity.replaceChildren(...originalEntries);
  filter.value = "all";
  filterActivity();
  find("#notice").textContent = "Sample ticket reset";
};
