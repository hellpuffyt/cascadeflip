const page = location.pathname.includes('two') ? import('./two.js') : import('./one.js')
page.then((m) => { document.querySelector('#app').innerHTML = m.html })
