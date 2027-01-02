let previousClick

function actionButton(label, handler) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  button.onclick = handler
  return button
}

export function bindActions(row, item, { folder, label: getLabel, rename, addNote, addFolder, move, extra = [], remove }) {
  const entry = row.firstElementChild
  const trigger = row.lastElementChild
  const name = folder ? item.name : item.title
  const label = getLabel?.() || name || 'Untitled'
  const key = (folder ? 'folder-' : 'note-') + item.id
  row.dataset.libraryItem = key
  const currentEntry = () => document.querySelector(
    '[data-library-item="' + CSS.escape(key) + '"]'
  )?.firstElementChild

  let editor
  function editName() {
    if (editor) return
    editor = document.createElement('form')
    editor.className = 'rowRename'
    const input = document.createElement('input')
    input.type = 'text'
    if (folder) input.maxLength = 80
    input.value = name || ''
    input.setAttribute('aria-label', folder ? 'Folder name' : 'Note title')
    const error = document.createElement('span')
    error.className = 'rowRenameError'
    error.setAttribute('role', 'alert')
    editor.append(input, error)
    row.insertBefore(editor, trigger)
    row.classList.add('renaming')
    let saving = false

    function finish() {
      editor.remove()
      editor = null
      row.classList.remove('renaming')
      currentEntry()?.focus()
    }

    editor.onsubmit = async event => {
      event.preventDefault()
      if (saving) return
      if (input.value.trim() === (name || '').trim()) {
        finish()
        return
      }
      saving = true
      input.readOnly = true
      error.textContent = ''
      input.removeAttribute('aria-invalid')
      let message
      try {
        message = await rename(input.value)
      } catch {
        message = 'Could not save the name.'
      }
      if (!message) {
        finish()
        return
      }
      saving = false
      input.readOnly = false
      input.setAttribute('aria-invalid', 'true')
      error.textContent = message
      input.focus()
    }
    input.onkeydown = event => {
      if (event.key === 'Escape' && !saving) {
        event.preventDefault()
        finish()
      }
    }
    input.focus()
    input.select()
  }

  const menu = document.createElement('div')
  menu.className = 'rowMenu'
  menu.popover = 'auto'
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', 'Actions for ' + label)
  trigger.setAttribute('aria-label', 'Actions for ' + label)
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.setAttribute('aria-expanded', 'false')
  trigger.title = 'Actions'

  function run(handler) {
    menu.hidePopover()
    trigger.focus()
    handler()
  }

  function menuItem(text, handler) {
    const option = actionButton(text, () => run(handler))
    option.setAttribute('role', 'menuitem')
    option.tabIndex = -1
    menu.append(option)
  }

  menuItem('Rename', editName)
  if (folder) {
    menuItem('New note here', addNote)
    menuItem('New folder here', addFolder)
  }
  for (const [text, handler] of extra) menuItem(text, handler)
  menuItem(folder ? 'Move' : 'Move or reorder', move)
  if (remove) menuItem('Move to trash', remove)
  row.insertBefore(menu, trigger)

  function openMenu(x, y) {
    if (editor) return
    const anchor = trigger.getBoundingClientRect()
    menu.showPopover()
    const bounds = menu.getBoundingClientRect()
    const left = Math.max(6, Math.min(x ?? anchor.right - bounds.width, innerWidth - bounds.width - 6))
    const top = Math.max(6, Math.min(y ?? anchor.bottom + 3, innerHeight - bounds.height - 6))
    menu.style.left = left + 'px'
    menu.style.top = top + 'px'
    menu.firstElementChild.focus()
  }

  menu.addEventListener('beforetoggle', event => {
    trigger.setAttribute('aria-expanded', String(event.newState === 'open'))
  })
  menu.onkeydown = event => {
    const options = [...menu.children]
    const index = options.indexOf(document.activeElement)
    if (event.key === 'Escape') {
      menu.hidePopover()
      trigger.focus()
    } else if (event.key === 'ArrowDown') {
      options[(index + 1) % options.length].focus()
    } else if (event.key === 'ArrowUp') {
      options[(index - 1 + options.length) % options.length].focus()
    } else if (event.key === 'Home') {
      options[0].focus()
    } else if (event.key === 'End') {
      options.at(-1).focus()
    } else {
      return
    }
    event.preventDefault()
  }
  menu.addEventListener('focusout', event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget) &&
        menu.matches(':popover-open')) menu.hidePopover()
  })

  trigger.onclick = () => {
    if (menu.matches(':popover-open')) menu.hidePopover()
    else openMenu()
  }
  row.oncontextmenu = event => {
    if (editor) return
    event.preventDefault()
    if (event.clientX || event.clientY) openMenu(event.clientX, event.clientY)
    else openMenu()
  }
  entry.addEventListener('keydown', event => {
    if (event.key === 'F2') editName()
    else if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') openMenu()
    else return
    event.preventDefault()
  })
  entry.addEventListener('click', event => {
    if (event.detail === 0 || event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents) {
      previousClick = null
      return
    }
    // Opening an item can rebuild the sidebar between the two clicks.
    const secondClick = previousClick?.key === key &&
      event.timeStamp - previousClick.time < 400 &&
      Math.hypot(event.clientX - previousClick.x, event.clientY - previousClick.y) < 8
    if (secondClick) {
      previousClick = null
      event.preventDefault()
      event.stopImmediatePropagation()
      editName()
    } else {
      previousClick = { key, time: event.timeStamp, x: event.clientX, y: event.clientY }
    }
  }, true)
  entry.addEventListener('dblclick', editName)
  entry.addEventListener('dragstart', () => { previousClick = null })

  if (folder) {
    for (const [icon, text, handler] of [
      ['new', 'New note here', addNote],
      ['addFolder', 'New folder here', addFolder]
    ]) {
      const shortcut = actionButton('', handler)
      shortcut.append(document.getElementById(icon).firstElementChild.cloneNode(true))
      shortcut.className = 'rowShortcut'
      shortcut.title = text
      shortcut.setAttribute('aria-label', text + ' in ' + label)
      row.insertBefore(shortcut, menu)
    }
  }
}
