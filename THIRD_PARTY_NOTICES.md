# Éléments repris d'autres projets

## three.js

La vue 3D utilise three.js 0.187.0 (licence MIT), copié dans `docs/vendor/three/` : voir `docs/vendor/three/LICENSE` et `VERSION.md`.

## Textures de la vue 3D (`docs/textures/`)

Les textures de `docs/textures/` viennent du projet libre **Open Industry Project** (https://github.com/Open-Industry-Project/Open-Industry-Project), dont la notice indique qu'elles sont faites pour ce projet et diffusées sous licence MIT. Elles ont été réduites (512 ou 256 pixels) et converties en WebP pour Learn I/O :

| Fichier | Fichier d'origine |
|---|---|
| `BeltFabric.webp` | `public/textures/BeltFabric.jpg` |
| `BoxCardboard.webp`, `BoxCardboardNormal.webp`, `BoxCardboardRoughness.webp` | `public/textures/BoxCardboard*.webp` |
| `BuildingFloor.webp` | `public/textures/BuildingFloor.webp` |
| `Metal.webp` | `public/textures/Metal.webp` |
| `TreadPlate.webp`, `TreadPlateNormal.webp` | `public/textures/TreadPlate*.webp` |
| `PalletWood.webp`, `PalletWoodNormal.webp` | `public/textures/PalletWood*.webp` |

Learn I/O n'utilise ni le nom ni les logos d'Open Industry Project, que leur licence ne couvre pas. Le style de lumière de la vue 3D (ciel, lumière principale, lumière d'appoint, ombres) s'inspire de leur rendu ; le code de Learn I/O est écrit pour Learn I/O.

Licence d'origine de ces textures :

```
The MIT License (MIT)

Copyright (c) 2024-present, Automation Standard LLC and Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
