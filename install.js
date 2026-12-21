(()=>{
 const button=document.getElementById('install')
 let promptEvent
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptEvent=e})
 window.addEventListener('appinstalled',()=>button.style.display='none')
 button.onclick=async()=>{
   if(promptEvent){
     const event=promptEvent
     promptEvent=null
     try{await event.prompt();return}catch{}
   }
   const dialog=document.createElement('dialog')
   dialog.innerHTML='<h2>Install Aspire</h2><p>Open this link directly in Chrome on Android. In the ⋮ menu, choose Add to Home screen, then Install if offered. A shortcut alone may need internet.</p><p>On desktop, use the install icon in Chrome or Edge. If installation is unavailable, use Backups to download the offline planner.</p><p>On iPhone or iPad, open in Safari and choose Share → Add to Home Screen.</p><p>Open Backups to check offline readiness. Keep a full backup before changing browsers.</p><form method="dialog"><button class="primary">Got it</button></form>'
   document.body.append(dialog)
   dialog.onclose=()=>dialog.remove()
   dialog.showModal()
 }
})()
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{})
