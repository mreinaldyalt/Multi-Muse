const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const page = (title: string, body: string, script = '') => `<!doctype html><html lang="id"><meta charset="utf-8"><title>${escape(title)}</title>
<style>:root{color-scheme:light dark}body{margin:0;height:100vh;display:grid;place-content:center;font:15px/1.5 system-ui;background:light-dark(#fff,#121312);color:light-dark(#171817,#ecedea)}
p{margin:0;color:light-dark(#62655f,#9b9e97)}b{font-size:22px;font-weight:650}i{display:block;width:28px;height:4px;margin-bottom:14px}</style>${body}${script ? `<script>${script}</script>` : ''}</html>`

/** Shown for a moment while an account's profile is being prepared. */
export const openPage = (name: string, color: string) =>
  page(name, `<main><i style="background:${escape(color)}"></i><b>${escape(name)}</b><p>Membuka Muse</p></main>`)

/** The first moment of the browser in the panel. */
export const webPage = () => page('Browser', '<main><p>Membuka halaman</p></main>')

/** Keeps Chrome running while accounts are looked at without a window. */
export const guardPage = () =>
  page('Penjaga Multi Muse', '<main><b>Penjaga Multi Muse</b><p>Biarkan jendela ini diminimize. Auto approve dan broadcast berjalan lewat sini.</p></main>')

/** Stands in for Muse while the account rests. It goes back by itself as soon as the window is seen. */
export const restPage = (id: string, name: string, color: string) =>
  page(name, `<main><i style="background:${escape(color)}"></i><b>${escape(name)}</b><p>Sedang istirahat untuk menghemat memori</p></main>`,
    `const wake=()=>{if(document.visibilityState==='visible')location.href='/wake/${escape(id)}'};document.addEventListener('visibilitychange',wake);wake()`)
