// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

'use strict';

const element = (id) => document.getElementById(id);

// A select-only combobox for the bundled WebView panels. Keep focus on
// the button so the panel can disable and restore it while saving.
function desktopPicker(button) {
  const main = button.closest('main');
  const list = document.createElement('div');
  list.id = button.id + '-options';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-labelledby', button.id);
  button.setAttribute('aria-controls', list.id);
  button.after(list);
  let active;
  let scrollTop;
  let prefix = '';
  let lastKey = 0;

  function close() {
    if (list.hidden) return;
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.removeAttribute('aria-activedescendant');
    prefix = '';
  }

  function highlight(option) {
    active?.classList.remove('active');
    active = option;
    active.classList.add('active');
    button.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  }

  function open() {
    if (!list.childElementCount || button.matches(':disabled')) return;
    button.focus({ preventScroll: true });
    scrollTop = main.scrollTop;
    const rect = button.getBoundingClientRect();
    list.hidden = false;
    list.style.minWidth = rect.width + 'px';
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const flip = below < list.scrollHeight + 2 && above > below;
    list.style.maxHeight = Math.min(280, flip ? above : below) + 'px';
    list.style.top = (flip ? rect.top - 4 - list.offsetHeight : rect.bottom + 4) + 'px';
    list.style.left = Math.min(rect.left, window.innerWidth - list.offsetWidth - 8) + 'px';
    button.setAttribute('aria-expanded', 'true');
    highlight(list.querySelector('[aria-selected="true"]'));
  }

  function show(option) {
    button.value = option?.dataset.value ?? '';
    button.textContent = option?.textContent ?? '';
    for (const item of list.children) {
      item.setAttribute('aria-selected', String(item === option));
    }
  }

  function choose(option) {
    close();
    if (button.matches(':disabled') || option.dataset.value === button.value) return;
    show(option);
    button.dispatchEvent(new Event('change', { bubbles: true }));
  }

  button.addEventListener('click', () => list.hidden ? open() : close());
  button.addEventListener('blur', close);
  window.addEventListener('blur', close);
  window.addEventListener('resize', close);
  main.addEventListener('scroll', () => {
    if (main.scrollTop !== scrollTop) close();
  });
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    if (event.target !== list) choose(event.target);
  });
  button.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.isComposing) return;
    const key = event.key;
    if (key === 'Escape' || key === 'Enter' || key === ' ') {
      if (list.hidden) return;
      event.preventDefault();
      event.stopPropagation(); // Escape closes the list before the welcome window.
      if (key === 'Escape') close();
      else choose(active);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key) && key.length !== 1) return;
    event.preventDefault();
    if (list.hidden) open();
    if (list.hidden) return;
    if (key === 'ArrowDown') highlight(active.nextElementSibling ?? active);
    else if (key === 'ArrowUp') highlight(active.previousElementSibling ?? active);
    else if (key === 'Home') highlight(list.firstElementChild);
    else if (key === 'End') highlight(list.lastElementChild);
    else {
      if (event.timeStamp - lastKey > 600) prefix = '';
      prefix += key.toLocaleLowerCase();
      lastKey = event.timeStamp;
      const match = [...list.children].find((item) =>
        item.textContent.toLocaleLowerCase().startsWith(prefix),
      );
      if (match) highlight(match);
    }
  });

  // Preserve the chosen ID on a refresh, including client reordering and
  // translations. An unchanged refresh must leave the open list alone.
  return (choices, value = button.value) => {
    if (button.value === value && choices.length === list.childElementCount &&
        choices.every(({ id, name }, index) =>
          list.children[index].dataset.value === id && list.children[index].textContent === name
        )) return;
    close();
    list.replaceChildren(...choices.map(({ id, name, lang }, index) => {
      const item = document.createElement('div');
      item.id = list.id + '-' + index;
      item.dataset.value = id;
      if (lang) item.lang = lang;
      item.setAttribute('role', 'option');
      item.textContent = name;
      return item;
    }));
    show([...list.children].find((item) => item.dataset.value === value) ?? list.firstElementChild);
  };
}

function showValue(id, value, placeholder) {
  const field = element(id);
  field.textContent = value ?? placeholder;
  field.nextElementSibling.hidden = !value;
}

// Shows whether the OS shows the app's notifications, and what turns them
// on: the OS's question while the user was never asked, else its settings.
// A page with a switch for each kind of notice, the statuses of a run and
// updates, shows which are on, and Settings scrolls to them when a notice
// opened it there. The switch of updates shows only where the app checks
// for them.
function showNotifications({
  permission,
  settings,
  muted,
  mutedWorkflows,
  mutedWorkspaces,
  updates,
}) {
  const hint = element('notifications-hint');
  const button = element('notifications');
  const switches = document.querySelectorAll('[data-status]');
  element('notifications-section').hidden = permission === 'unavailable';
  const t = desktopText.t;
  if (permission === 'notAsked') {
    hint.textContent = t('notifications.ask');
    button.textContent = t('notifications.turnOn');
  } else {
    hint.textContent = permission === 'allowed'
      ? t(switches.length ? 'notifications.onBelow' : 'notifications.onInSettings')
      : t('notifications.off', { settings });
    button.textContent = t('notifications.openSettings', { settings });
  }
  button.hidden = permission !== 'notAsked' && !settings;
  for (const status of switches) {
    status.checked = !muted.includes(status.dataset.status);
  }
  const updateNotices = element('update-notices');
  if (updateNotices) updateNotices.hidden = !updates;
  showMuted(mutedWorkflows, mutedWorkspaces);
  revealNotifications();
}

// Set while Settings scrolls to its notifications once they show, as when a
// notice opened it there.
let revealing = location.hash === '#notifications';
function revealNotifications() {
  const section = element('notifications-section');
  if (!revealing || section.hidden) return;
  revealing = false;
  section.scrollIntoView({ block: 'start' });
}
window.addEventListener('dagu:notifications', () => {
  revealing = true;
  revealNotifications();
});

// Lists the workflows and workspaces whose notifications are muted, each
// with a button that unmutes it, on a page with the list. A focused button
// stays focused when its row is drawn again; when its row is gone, as after
// an unmute, the focus moves to the row that takes its place, or to the
// heading of an empty list.
function showMuted(workflows, workspaces) {
  const heading = element('muted');
  if (!heading) return;
  const t = desktopText.t;
  const shown = [...heading.parentElement.querySelectorAll('[data-unmute]')];
  const index = shown.indexOf(document.activeElement);
  const focused = shown[index]?.dataset;
  const rows = [
    ...workflows.map((name) => ({ kind: 'workflow', name })),
    ...workspaces.map((name) => ({ kind: 'workspace', name })),
  ].map(({ kind, name }) => {
    const title = document.createElement('span');
    title.className = 'muted-name';
    title.textContent = name;
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = t(`notifications.${kind}`);
    const label = document.createElement('span');
    label.append(title, hint);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t('notify.unmute');
    button.setAttribute('aria-label', t('notifications.unmuteName', { name }));
    button.dataset.unmute = kind;
    button.dataset.name = name;
    const row = document.createElement('div');
    row.className = 'row muted-row';
    row.append(label, button);
    return row;
  });
  for (const row of heading.parentElement.querySelectorAll('.muted-row')) row.remove();
  heading.after(...rows);
  element('muted-hint').textContent = t(
    rows.length ? 'notifications.mutedHint' : 'notifications.mutedNone',
  );
  if (index < 0) return;
  const buttons = rows.map((row) => row.lastChild);
  const again =
    buttons.find(({ dataset }) =>
      dataset.unmute === focused.unmute && dataset.name === focused.name
    ) ??
    buttons[Math.min(index, buttons.length - 1)] ??
    heading.querySelector('h3');
  again.focus({ preventScroll: true });
}

// Each panel reads its own view. Commands that restart Dagu can fail after
// saving, so read back the actual state even when the command fails.
function desktopPanel(read, render) {
  const invoke = (command, args) =>
    window.__TAURI_INTERNALS__.invoke(command, args);
  const controls = element('controls');
  const retry = element('retry');
  const status = element('status');
  const close = element('done');
  const progressDelay = 200;
  let revision = 0;
  let busy = false;
  // Set when the app said the view changed while a command ran.
  let changed = false;
  // The status that asks the user to answer the OS's question.
  let question = '';
  let copyNotice;

  function say(message, state = '') {
    clearTimeout(copyNotice);
    status.textContent = message;
    status.dataset.state = state;
  }

  async function refresh() {
    await desktopText.ready;
    const request = ++revision;
    try {
      const view = await invoke(read);
      if (request !== revision) return;
      render(view);
      if (!retry.hidden) say('');
      retry.hidden = true;
      controls.disabled = false;
    } catch (err) {
      if (request !== revision) return;
      controls.disabled = true;
      retry.hidden = false;
      say(String(err), 'error');
      return;
    }
    // The OS may take a moment to tell, so the page does not wait for it.
    readNotifications(request);
  }

  async function readNotifications(request) {
    try {
      const notifications = await invoke('read_notifications');
      if (request === revision) showNotifications(notifications);
    } catch {
      if (request === revision) element('notifications-section').hidden = true;
    }
  }

  async function run(command, args, pending, done, asks = false) {
    if (busy || controls.disabled) return;
    busy = true;
    revision++;
    const focused = document.activeElement;
    controls.setAttribute('aria-busy', 'true');
    controls.disabled = true;
    if (close) close.disabled = true;
    // A fast save should show only its result.
    const progress = setTimeout(() => say(pending, 'pending'), progressDelay);
    try {
      const result = await invoke(command, args);
      say(done ?? result ?? '', 'success');
      if (asks) question = status.textContent;
    } catch (err) {
      say(String(err), 'error');
    } finally {
      clearTimeout(progress);
      await refresh();
      controls.removeAttribute('aria-busy');
      busy = false;
      if (close) close.disabled = false;
      if (changed) reread();
      if (document.activeElement === document.body) {
        focused.focus({ preventScroll: true });
      }
    }
  }

  element('install-cli').addEventListener('click', () =>
    run('install_cli', {}, desktopText.t('panel.installingCli')),
  );
  element('notifications').addEventListener('click', () =>
    run('set_up_notifications', {}, desktopText.t('panel.opening'), undefined, true),
  );
  for (const button of document.querySelectorAll('.copy')) {
    button.addEventListener('click', async () => {
      const field = button.previousElementSibling;
      try {
        await navigator.clipboard.writeText(field.textContent);
      } catch {
        // Some WebViews do not expose the Clipboard API on app URLs.
        const selection = window.getSelection();
        selection.selectAllChildren(field);
        if (!document.execCommand?.('copy')) {
          say(desktopText.t('panel.copyShortcut'), 'error');
          return;
        }
        selection.removeAllRanges();
      }
      if (!busy) {
        say(desktopText.t('panel.copied'), 'success');
        copyNotice = setTimeout(() => say(''), 2000);
      }
    });
  }
  retry.addEventListener('click', refresh);
  // Reads the view again once the user answered the OS's question. Only
  // the question in the status is then out of date: the answer may come
  // from the other panel.
  function reread() {
    changed = false;
    if (question && status.textContent === question) say('');
    question = '';
    refresh();
  }

  // The app tells the panel once the user answers, also while a command
  // runs.
  window.addEventListener('dagu:refresh', () => {
    if (busy) changed = true;
    else reread();
  });
  window.addEventListener('focus', () => {
    if (!busy) refresh();
  });
  // The texts of the view follow a change of language, also one that a
  // command of the panel made.
  desktopText.onChange(() => {
    if (busy) changed = true;
    else refresh();
  });
  // The language of the app and of its window, which the panels offer
  // first since a new install starts in the language of the OS.
  const language = element('language');
  const languages = desktopPicker(language);
  const showLanguage = () => {
    languages([
      { id: 'en', lang: 'en', name: 'English' },
      { id: 'ja', lang: 'ja', name: '日本語' },
      { id: 'zh-CN', lang: 'zh-CN', name: '简体中文' },
      { id: 'de', lang: 'de', name: 'Deutsch' },
      { id: 'fr', lang: 'fr', name: 'Français' },
    ], desktopText.locale());
  };
  desktopText.ready.then(showLanguage);
  desktopText.onChange(showLanguage);
  language.addEventListener('change', () =>
    run('set_locale', { locale: language.value }, '', ''),
  );
  refresh();
  return run;
}
