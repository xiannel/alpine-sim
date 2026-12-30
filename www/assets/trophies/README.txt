ALPINE-SIM 3D TROPHY ROOM — LOCAL OFFLINE ASSET DROP-IN GUIDE
==============================================================
Place optional custom 3D (.glb) or rendered artwork (.webp) files in this folder:
  www/assets/trophies/

Supported filenames (automatically detected offline; .glb takes priority over .webp,
and built-in procedural Three.js PBR 3D models act as automatic fallback):

  Big Crystal Globe (Overall WC):
    globe_overall.glb       | globe_overall.webp

  Small Crystal Globe (Discipline WC — DH / SG / GS / SL):
    globe_discipline.glb    | globe_discipline.webp
    (optional discipline-specific: globe_dh.glb, globe_sg.glb, globe_gs.glb, globe_sl.glb)

  Olympic Winter Games Medals (OWG):
    medal_owg_gold.glb      | medal_owg_gold.webp
    medal_owg_silver.glb    | medal_owg_silver.webp
    medal_owg_bronze.glb    | medal_owg_bronze.webp

  FIS World Ski Championships Medals (WSC):
    medal_wsc_gold.glb      | medal_wsc_gold.webp
    medal_wsc_silver.glb    | medal_wsc_silver.webp
    medal_wsc_bronze.glb    | medal_wsc_bronze.webp

  World Cup Race Victory Trophy:
    trophy_wc_win.glb       | trophy_wc_win.webp

  Continental Cup Title Trophy:
    trophy_coc.glb          | trophy_coc.webp

Notes:
- Keep .glb models under ~3 MB with embedded textures for instant mobile WebView loads.
- Models are automatically centered, scaled to pedestal height, and lit with offline PBR RoomEnvironment.
