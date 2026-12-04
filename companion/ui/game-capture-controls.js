export class GameCaptureControls {
  constructor({root,command}) {
    this.root=root; this.command=command; this.snapshot=null; this.abort=new AbortController();
    this.heading=document.createElement('h3'); this.description=document.createElement('p'); this.description.className='helper-text';
    this.button=document.createElement('button'); this.button.type='button'; this.button.className='button secondary';
    this.feedback=document.createElement('p'); this.feedback.className='helper-text'; this.feedback.setAttribute('role','status');
    root.append(this.heading,this.description,this.button,this.feedback);
    this.button.addEventListener('click',async()=>{this.button.disabled=true;try{const result=await command('gameCapture.open');if(!result?.ok)throw Error();}catch{this.feedback.textContent=this.tr('La capture est indisponible.','Capture is unavailable.');}finally{this.update(this.snapshot);}},{signal:this.abort.signal});
    this.update(null);
  }
  tr(fr,en){return this.snapshot?.language==='en'?en:fr;}
  update(snapshot){this.snapshot=snapshot;this.heading.textContent=this.tr('Highway, score et paroles — capture du jeu','Highway, score and lyrics — game capture');this.description.textContent=this.tr('Recadrez la fenêtre Clone Hero pour ajouter la highway, le score et les paroles comme sources séparées dans OBS ou TikTok LIVE Studio. Ces sources gardent le fond du jeu.','Crop the Clone Hero window to add the highway, score and lyrics as separate sources in OBS or TikTok LIVE Studio. These sources include the game background.');this.button.textContent=this.tr('Ouvrir l’aperçu de capture','Open capture preview');this.button.disabled=snapshot?.gameCapture?.available!==true;}
  dispose(){this.abort.abort();}
}
