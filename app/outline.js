const headings = new Map()

function collectHeadings(blocks, entries = []) {
  for (const block of blocks) {
    if (block.type === 'heading') {
      entries.push({block, children: collectHeadings(block.children ?? [])})
    } else {
      collectHeadings(block.children ?? [], entries)
    }
  }
  return entries
}

function readCollapsed(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    return new Set(Array.isArray(saved) ? saved : [])
  } catch {
    return new Set()
  }
}

export function updateOutline(id, text) {
  const entry = headings.get(id)
  if (!entry) return
  const label = text.trim() || 'Heading'
  entry.link.textContent = label
  entry.link.title = label
  entry.toggle?.setAttribute('aria-label', 'Toggle subsections of ' + label)
}

export function renderOutline(note, go) {
  const outline = document.getElementById('outline')
  outline.replaceChildren()
  headings.clear()
  if (!note) return

  const entries = collectHeadings(note.blocks)
  if (!entries.length) return

  const key = 'melete.outlineCollapsed.' + note.id
  const collapsed = readCollapsed(key)

  function renderList(items, depth = 0) {
    const list = document.createElement('ul')
    list.className = 'outline-list'
    list.setAttribute('role', 'list')

    for (const {block, children} of items) {
      const item = document.createElement('li')
      const row = document.createElement('div')
      row.className = 'outline-row'
      row.style.setProperty('--outline-depth', depth)
      item.append(row)
      list.append(item)

      const link = document.createElement('button')
      link.type = 'button'
      link.className = 'outline-heading'
      link.onclick = () => go(block.id)

      let toggle
      if (children.length) {
        const childList = renderList(children, depth + 1)
        childList.id = 'outline-children-' + block.id
        item.append(childList)

        toggle = document.createElement('button')
        toggle.type = 'button'
        toggle.className = 'outline-toggle'
        toggle.setAttribute('aria-controls', childList.id)
        function setExpanded(expanded) {
          toggle.setAttribute('aria-expanded', expanded)
          childList.hidden = !expanded
        }
        setExpanded(!collapsed.has(block.id))
        toggle.onclick = () => {
          const expanded = childList.hidden
          if (expanded) collapsed.delete(block.id)
          else collapsed.add(block.id)
          setExpanded(expanded)
          localStorage.setItem(key, JSON.stringify([...collapsed]))
        }
        row.append(toggle)
      }
      row.append(link)
      headings.set(block.id, {link, toggle})
      updateOutline(block.id, block.text)
    }
    return list
  }

  outline.append(renderList(entries))
}
