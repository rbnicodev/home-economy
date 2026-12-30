import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'

// Rutas relativas: funciona igual en la raíz de un dominio que en GitHub Pages (/repo/).
export default defineConfig({ base: './', plugins: [preact()], build: { target: 'es2022' } })
