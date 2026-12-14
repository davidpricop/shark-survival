# Shark Survival (prototipo)

Juego de supervivencia en una balsa en mar abierto, para el navegador del móvil, hecho con three.js.

- Jugar: https://davidpricop.github.io/shark-survival/
- Recoge restos flotantes con el gancho (un arco muestra dónde caerá y qué recogerá), amplía y repara la balsa, construye un destilador solar y un sedal de pesca, y defiéndela del tiburón.
- Restos flotantes, balsa y herramientas con modelos y texturas escaneados de objetos reales. Sonido generado por código, guardado automático en el navegador, solo en horizontal.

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
