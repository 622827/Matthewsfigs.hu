/* A three.js-ből csak a 3D raktárhoz (raktar3d.js) kellő osztályok, egy fájlban.
   Újraépítés egy üres mappában:
     npm i three@0.180.0 esbuild@0.25.9
     npx esbuild build.mjs --bundle --minify --format=esm --legal-comments=none --outfile=three-0.180.0.min.js
   (a kész fájl első sora a licencre mutató megjegyzés: --banner:js) */
export { WebGLRenderer, Scene, PerspectiveCamera, Mesh, InstancedMesh, BufferGeometry, BufferAttribute, MeshLambertMaterial, MeshBasicMaterial,
  HemisphereLight, DirectionalLight, PointLight, CanvasTexture, Color, Vector3, Matrix4, Ray, Box3, SRGBColorSpace, PCFSoftShadowMap, AdditiveBlending } from "three";
