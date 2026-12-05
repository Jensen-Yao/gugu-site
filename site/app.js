'use strict'

const theme = document.querySelector('.theme-picker select')
const themeStorageKey = 'gugu.site.appearance.v3'
function applyTheme(value) {
  theme.value = ['light', 'dark'].includes(value) ? value : 'auto'
  if (theme.value === 'auto') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme.value
}
try { applyTheme(localStorage.getItem(themeStorageKey)) } catch { applyTheme('auto') }
theme.addEventListener('change', () => {
  applyTheme(theme.value)
  try { localStorage.setItem(themeStorageKey, theme.value) } catch { /* Storage is optional. */ }
})

const tabList = document.querySelector('.flow-select')
const tabs = [...tabList.querySelectorAll('.flow-option')]
tabList.setAttribute('role', 'tablist')
tabs.forEach(tab => {
  tab.setAttribute('role', 'tab')
  tab.setAttribute('aria-controls', tab.hash.slice(1))
  document.getElementById(tab.hash.slice(1)).setAttribute('role', 'tabpanel')
})
const narrow = matchMedia('(max-width:760px)')
function setOrientation() {
  tabList.setAttribute('aria-orientation', narrow.matches ? 'horizontal' : 'vertical')
}
setOrientation()
narrow.addEventListener('change', setOrientation)

function selectTab(active, updateAddress = false) {
  tabs.forEach(tab => {
    const selected = tab === active
    tab.tabIndex = selected ? 0 : -1
    tab.setAttribute('aria-selected', String(selected))
    document.getElementById(tab.hash.slice(1)).hidden = !selected
  })
  if (updateAddress) history.replaceState(null, '', active.hash)
}
const aliases = {
  'hero-title': 'workspace', 'workspace-title': 'workspace',
  'tab-market': 'preview-market', 'market-chart': 'preview-market', 'chart-period-label': 'preview-market',
  capabilities: 'workflow', 'capabilities-title': 'workflow', 'faq-title': 'questions',
  'copy-install': 'start', 'copy-status': 'start', 'install-code': 'start'
}
function readAddress() {
  const id = location.hash.slice(1)
  const active = tabs.find(tab => tab.id === id || tab.hash.slice(1) === id)
  selectTab(active || tabs[0])
  if (Object.hasOwn(aliases, id)) {
    const target = document.getElementById(aliases[id])
    history.replaceState(null, '', '#' + target.id)
    target.scrollIntoView()
  } else if (active) {
    document.getElementById(id).scrollIntoView({block:'nearest'})
  }
}
readAddress()
window.addEventListener('hashchange', readAddress)
tabs.forEach((tab, index) => {
  tab.addEventListener('click', event => {
    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return
    event.preventDefault()
    selectTab(tab, true)
  })
  tab.addEventListener('keydown', event => {
    let next
    switch (event.key) {
      case 'ArrowDown': case 'ArrowRight': next = (index + 1) % tabs.length; break
      case 'ArrowUp': case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    selectTab(tabs[next], true)
    tabs[next].focus()
  })
})

const dialog = document.getElementById('lightbox')
const photo = dialog.querySelector('.viewer-image img')
let returnFocus
document.querySelectorAll('a.zoom').forEach(link => link.addEventListener('click', event => {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || !dialog.showModal) return
  event.preventDefault()
  returnFocus = link
  photo.src = link.href
  photo.alt = link.closest('figure')?.querySelector('img')?.alt || link.dataset.title
  dialog.querySelector('#image-title').textContent = link.dataset.title
  dialog.querySelector('#image-original').href = link.href
  dialog.showModal()
  dialog.querySelector('#image-close').focus()
}))
dialog.querySelector('#image-close').addEventListener('click', () => dialog.close())
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return
  const rect = dialog.getBoundingClientRect()
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close()
})
dialog.addEventListener('close', () => returnFocus?.focus({preventScroll:true}))
