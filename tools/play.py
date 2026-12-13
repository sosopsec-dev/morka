# Drive the real client in desktop-preview mode: python3 tools/play.py <script.json>
import sys, asyncio, json
from playwright.async_api import async_playwright
async def main():
    steps = json.load(open(sys.argv[1]))
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 720})
        pages = {}
        logs = []
        async def page(name):
            if name not in pages:
                pg = await ctx.new_page() if name == 'a' else await (await b.new_context(viewport={'width':1280,'height':720})).new_page()
                pg.on('console', lambda m, n=name: logs.append(n + ' ' + m.type + ': ' + m.text))
                pg.on('pageerror', lambda e, n=name: logs.append(n + ' PAGEERROR: ' + str(e)))
                pages[name] = pg
            return pages[name]
        for st in steps:
            pg = await page(st.get('page', 'a'))
            a = st['do']
            if a == 'goto': await pg.goto(st['url'])
            elif a == 'wait': await pg.wait_for_timeout(st['ms'])
            elif a == 'click': await pg.click(st['sel'])
            elif a == 'eval':
                r = await pg.evaluate(st['js']); print('EVAL', st.get('label',''), json.dumps(r)[:1500])
            elif a == 'shot': await pg.screenshot(path='/home/claude/shots/' + st['name'] + '.png'); print('shot', st['name'])
            elif a == 'mouse': await pg.mouse.click(st['x'], st['y'])
            elif a == 'key': await pg.keyboard.down(st['key']); await pg.wait_for_timeout(st.get('ms', 300)); await pg.keyboard.up(st['key'])
        for l in logs:
            if 'vite' in l or 'GPU stall' in l or 'willReadFrequently' in l: continue
            print(l[:400])
        await b.close()
asyncio.run(main())
