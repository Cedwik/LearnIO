# Le banc voit-il un défaut quand il y en a un ? On dessine un réseau, puis on le compare à un réseau volontairement faussé.
from drv import Page
with Page() as P:
    r=P.ev("""()=>{const A=__A,L=__L; let seen=0,total=0,lad=0,fbd=0;
      for(let seed=1;seed<=120;seed++){ const r=A.rng(seed*31+7); const nets=A.genNets(r,'sem-nonb'); const nt=nets[0];
        const flat=[]; const w=(l)=>l.forEach(e=>{ if(e.k==='par') e.br.forEach(w); else if(e.k==='no'||e.k==='nc') flat.push(e); }); w(nt.s); if(!flat.length) continue;
        const bL={lang:'LAD',kind:'OB',name:'MAIN',iface:[],nets:[]}, bF={lang:'FBD',kind:'OB',name:'MAIN',iface:[],nets:[]};
        L.proj(L.atParse(A.netsText(nets,'LAD'))); L.sel(null);
        const RL=A.ladRead(L.atNetSvg(bL,nt,0,null,new Map())), RF=A.fbdRead(L.atNetSvg(bF,nt,0,null,new Map()));
        // on fausse le modèle : un contact inversé
        const e=flat[Math.floor(r()*flat.length)]; e.k = e.k==='no'?'nc':'no';
        let dl=0,df=0,matters=0;
        for(let m=0;m<300;m++){ const bits={}; const at={bool:(v)=>{ if(!(v in bits)) bits[v]=r()<0.5?1:0; return bits[v]; }, edge:(k,v,i)=>at.edgeName(k,v), edgeName:(k,v)=>at.bool('e:'+k+v), cmp:(c)=>at.bool('c:'+c.a+c.op+c.b)};
          const ref=A.exprST(nt.s,at,{n:0}); e.k = e.k==='no'?'nc':'no'; const orig=A.exprST(nt.s,at,{n:0}); e.k = e.k==='no'?'nc':'no';
          if(ref!==orig) matters++; const l=RL.evalAt(at)[0], f=RF.evalAt(at)[0]; if(l!==ref) dl++; if(f!==ref) df++; }
        if(matters){ total++; if(dl) lad++; if(df) fbd++; }
      }
      return {total,lad,fbd};}""")
    print("réseaux faussés (un contact inversé) où l'erreur change le résultat :", r["total"], "| vus sur le dessin LAD :", r["lad"], "| vus sur le dessin FBD :", r["fbd"])
    raise SystemExit(0 if r["total"]>50 and r["lad"]==r["total"] and r["fbd"]==r["total"] else 1)
