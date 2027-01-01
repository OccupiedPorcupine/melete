const $ = id => document.getElementById(id)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {
  $('status').textContent = 'Offline cache unavailable'
})
function theme(light) {
  document.body.classList.toggle('light', light)
  localStorage.theme = light ? 'light' : 'dark'
}
theme(localStorage.theme === 'light')
$('theme').onclick = () => theme(localStorage.theme !== 'light')
$('menu').onclick = () => document.body.classList.toggle('closed')
if (innerWidth <= 800) document.body.classList.add('closed')
