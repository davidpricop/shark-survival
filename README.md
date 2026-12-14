# Shark Survival (prototipo)

Juego de supervivencia en una balsa en mar abierto, para el navegador del móvil, hecho con three.js.

- Jugar: https://davidpricop.github.io/shark-survival/
- Recoge restos flotantes con el gancho (un arco muestra dónde caerá y qué recogerá), amplía y repara la balsa, construye un destilador solar y un sedal de pesca, y defiéndela del tiburón.
- Restos flotantes, balsa y herramientas con modelos y texturas escaneados de objetos reales, luz de atardecer con sombras, y física en lo que flota: la cuerda del gancho cuelga y flota, lo que engancha se arrastra por el agua y los restos chocan con la balsa.
- Móvil (táctil, solo en horizontal) y PC (WASD, ratón, teclas en cada botón). Sonido generado por código y guardado automático en el navegador.

## Desarrollo

```
npm install
npm run dev      # servidor local
npm run build    # genera docs/, que es lo que publica GitHub Pages
```

Los modelos y texturas de `public/models` y `public/textures` salen de dos scripts (PowerShell):

```
pwsh scripts/fetch-polyhaven.ps1   # descarga los originales (1k) a assets-src/, comprobando su md5
pwsh scripts/build-assets.ps1      # los reduce para el móvil y los copia a public/
```

## Créditos

El océano, el cielo, la flotación y la vista submarina vienen de [Ultra-Water](https://github.com/IanCadle/Ultra-Water) (© 2026 Humpalumps, licencia MIT), en `src/ocean/` con su licencia y avisos de terceros. `src/ocean/OceanWorld.js` está adaptado de su `main.js` y `src/ocean/scene/floaters.js` tiene cambios para el juego.

Modelos (caja de madera, caja y bidón de plástico, garrafa, barril, salvavidas, cuchillo) y texturas (tablones, corteza, metal oxidado) de [Poly Haven](https://polyhaven.com), licencia CC0.

El tiburón está basado en «[Female Great White Shark - Rigged, 9 Animations](https://sketchfab.com/3d-models/female-great-white-shark-rigged-9-animations-9f61db4db17b4d14918d25c404af01fb)» de [Animal Animator](https://sketchfab.com/animalanimator), licencia [CC-BY 4.0](http://creativecommons.org/licenses/by/4.0/) (`public/licenses/shark-LICENSE.txt`). Cambios: textura reducida a 2048 px y material con iluminación en lugar del modo sin luz. Sketchfab pide iniciar sesión para descargarlo: el zip glTF se descomprime en `assets-src/shark/raw/` y `build-assets.ps1` lo prepara.
