# BF·TAC — Bomberos Forestales Sistema Operativo

## Despliegue en Vercel

### 1. Subir a GitHub
1. Crea un repo nuevo en github.com
2. Sube todos los archivos

### 2. Importar en Vercel
1. Ve a vercel.com → Add New Project
2. Importa tu repo de GitHub
3. En Environment Variables añade:
   - DISCORD_CLIENT_ID
   - DISCORD_CLIENT_SECRET
   - DISCORD_SERVER_ID
   - JWT_SECRET (cualquier string aleatorio largo)
   - BASE_URL (la URL de tu app en Vercel)

### 3. Discord Developer
1. Ve a discord.com/developers/applications
2. OAuth2 → Redirects → añade: https://TU-APP.vercel.app/auth/callback

## Hotkeys Radio
- K = Canal General (todos)
- L = Canal Brigada (tu unidad)
- J = Canal Mando (superiores)
- Mantener pulsado = PTT activo
- Soltar = fin transmisión

## Módulos
- Radio: PTT con voz real WebRTC, K/L/J hotkeys, pitido de walkie
- Personal: Fichas de guardia con entrada/salida
- Sanciones: Registro de faltas leve/grave/expulsión
- Rangos: Estructura jerárquica de bomberos forestales
