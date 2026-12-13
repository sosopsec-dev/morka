# Screenshot helper: python3 tools/shot.py <shot> [width height]
import sys, asyncio, json
from playwright.async_api import async_playwright
async def main():
    shots = sys.argv[1].split(',')
    w = int(sys.argv[2]) if len(sys.argv) > 2 else 1280; h = int(sys.argv[3]) if len(sys.argv) > 3 else 720
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': w, 'height': h})
        logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text))
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        for s in shots:
            q = s.split('&',1); await pg.goto(f'http://localhost:5173/?viewer=1&shot={q[0]}' + ('&'+q[1] if len(q)>1 else ''))
            try:
                await pg.wait_for_function('document.title === "READY"', timeout=90000)
            except Exception as e:
                print('timeout', s)
            info = await pg.evaluate('[window.__viewerInfo || null, window.__dbg || null, window.__dbg2 || null]')
            await pg.screenshot(path=f'/home/claude/shots/{s.replace("&","_").replace("=","")}.png')
            print(s, json.dumps(info))
        for l in logs[-15:]: print(l)
        await b.close()
asyncio.run(main())
