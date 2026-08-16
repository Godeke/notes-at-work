// Handles hover styling for the context menu
(function(){
  const menu=document.getElementById('editorCtxMenu');
  if(!menu) return;
  menu.addEventListener('mouseover', e=>{
    const item = e.target && e.target.closest && e.target.closest('[data-action]');
    if(item){
      [...menu.children].forEach(c=>c.style.background='');
      item.style.background='#e6f0ff';
    }
  });
  menu.addEventListener('mouseleave', ()=>{[...menu.children].forEach(c=>c.style.background='');});
})();
