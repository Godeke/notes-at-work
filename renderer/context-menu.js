// Handles hover styling for the context menu
(function(){
  const menu=document.getElementById('editorCtxMenu');
  if(!menu) return;
  menu.addEventListener('mouseover', e=>{
    if(e.target && e.target.dataset.action){
      [...menu.children].forEach(c=>c.style.background='');
      e.target.style.background='#e6f0ff';
    }
  });
  menu.addEventListener('mouseleave', ()=>{[...menu.children].forEach(c=>c.style.background='');});
})();
