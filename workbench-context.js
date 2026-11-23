/* Preserve the user's position during data-driven redraws without restoring stale values. */
window.QingchangWorkbenchContext=(()=>{
 let modalOrigin=null;
  const identity=node=>{
   if(!node)return null;
   const scopeNode=node.closest?.('[data-quick-segment],[data-quick-balance-segment]');
   const scope=scopeNode?.dataset?.quickSegment
    ?{attr:'data-quick-segment',id:scopeNode.dataset.quickSegment}
    :scopeNode?.dataset?.quickBalanceSegment
     ?{attr:'data-quick-balance-segment',id:scopeNode.dataset.quickBalanceSegment}
     :null;
   if(node.id)return{id:node.id,scope};
   if(node.dataset&&Object.keys(node.dataset).length)return{tag:node.tagName,attrs:Object.entries(node.dataset),scope};
   return scope?{tag:node.tagName,attrs:[],scope}:null;
  };
  function find(root,key){
   if(!key||!root)return null;
   let base=root;
   if(key.scope){
    const scoped=[...root.querySelectorAll('['+key.scope.attr+']')].find(node=>{
     const value=key.scope.attr==='data-quick-segment'?node.dataset.quickSegment:node.dataset.quickBalanceSegment;
     return value===key.scope.id;
    });
    if(!scoped)return null;
    base=scoped;
   }
   if(key.id)return base.querySelector('#'+CSS.escape(key.id));
   return [...base.querySelectorAll(key.tag)].find(node=>key.attrs.every(([k,v])=>node.dataset[k]===v))||null;
  }
 function capture(root){const modal=root.querySelector('[data-modal-context]'),focused=root.contains(document.activeElement)?document.activeElement:null;let selection=null;try{if(focused?.selectionStart!=null)selection=[focused.selectionStart,focused.selectionEnd]}catch(_){}
  return {page:root.querySelector('[data-page]')?.dataset.page,x:scrollX,y:scrollY,focus:identity(focused),selection,modal:modal?.dataset.modalContext,modalVersion:modal?.dataset.modalVersion||'',drafts:modal?[...modal.querySelectorAll('input:not([type=file]),textarea,select')].map(n=>({key:identity(n),value:n.value,checked:n.checked})):[],files:modal?[...modal.querySelectorAll('input[type=file]')].map(node=>({key:identity(node),node})):[],disclosures:[...root.querySelectorAll('.workflow-preferences,.monitor-options,.preflight-explainer,.order-disclosure')].map(n=>({className:n.className,id:n.id,open:n.open})),scroll:[...root.querySelectorAll('.account-table-wrap,.account-inspector,.account-inspector-body,.modal-body,.title-controls')].map(n=>({className:n.className,record:n.dataset.recordContext,x:n.scrollLeft,y:n.scrollTop}))};
 }
 function restore(root,old){const page=root.querySelector('[data-page]')?.dataset.page,modal=root.querySelector('[data-modal-context]');if(old.modal&&old.modal===modal?.dataset.modalContext&&String(old.modalVersion||'')===String(modal?.dataset.modalVersion||'')){for(const draft of old.drafts){const node=find(modal,draft.key);if(node){node.value=draft.value;if(['checkbox','radio'].includes(node.type))node.checked=draft.checked;}}for(const file of old.files){const node=find(modal,file.key);if(node)node.replaceWith(file.node);}}
  if(old.page===page){window.scrollTo(old.x,old.y);for(const disclosure of old.disclosures){const node=[...root.querySelectorAll('.workflow-preferences,.monitor-options,.preflight-explainer,.order-disclosure')].find(n=>disclosure.id?n.id===disclosure.id:n.className===disclosure.className);if(node)node.open=disclosure.open;}for(const pos of old.scroll){const node=[...root.querySelectorAll('.account-table-wrap,.account-inspector,.account-inspector-body,.modal-body,.title-controls')].find(n=>n.className===pos.className&&n.dataset.recordContext===pos.record);if(node){node.scrollLeft=pos.x;node.scrollTop=pos.y;}}
   if((!modal&&!old.modal)||(old.modal&&old.modal===modal?.dataset.modalContext)){const node=find(root,old.focus);if(node&&!node.disabled){node.focus({preventScroll:true});if(old.selection)try{node.setSelectionRange(...old.selection)}catch(_){}}}
  }else window.scrollTo(0,0);
  if(modal&&modal.dataset.modalContext!==old.modal){modalOrigin=old.focus;(modal.querySelector('input:not([type=file]),textarea,select')||modal).focus({preventScroll:true});}
  if(!modal&&old.modal){find(root,modalOrigin)?.focus({preventScroll:true});modalOrigin=null;}
 }
 document.addEventListener('keydown',event=>{const app=document.getElementById('app');if(app?.inert)return;const modal=app?.querySelector('[data-modal-context]');if(!modal){if(event.key==='Escape')app?.querySelector('[data-act="account-close-detail"],[data-act="rental-close-detail"]')?.click();return;}if(event.key==='Escape'){event.preventDefault();modal.querySelector('[data-act="close-modal"]')?.click();return;}if(event.key!=='Tab')return;const items=[...modal.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(n=>!n.disabled&&n.tabIndex>=0&&n.getClientRects().length);if(!items.length)return;const first=items[0],last=items.at(-1);if(event.shiftKey&&(document.activeElement===first||document.activeElement===modal)){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}});
 return {capture,restore};
})();
