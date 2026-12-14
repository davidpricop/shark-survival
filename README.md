# Shark Survival (prototipo)

Juego de supervivencia en una balsa en mar abierto, para el navegador del móvil, hecho con three.js.

- Jugar: https://davidpricop.github.io/shark-survival/
- Recoge restos flotantes con el gancho (un arco muestra dónde caerá y qué recogerá), amplía y repara la balsa, construye un destilador solar y un sedal de pesca, y defiéndela del tiburón.
- Sonido y texturas generados por código, guardado automático en el navegador, solo en horizontal.

## Desarrollo

```
npm install
npm run dev      # servidor local
npm run build    # genera docs/, que es lo que publica GitHub Pages
```

## Créditos

El océano, el cielo, la flotación y la vista submarina vienen de [Ultra-Water](https://github.com/IanCadle/Ultra-Water) (© 2026 Humpalumps, licencia MIT), en `src/ocean/` con su licencia y avisos de terceros. `src/ocean/OceanWorld.js` está adaptado de su `main.js` y `src/ocean/scene/floaters.js` tiene cambios para el juego.
