# Tạo public/ma-tran.html từ page.html + core.js + JSZip + file mẫu ma trận. Chạy ở gốc kho: python3 tools/ma-tran/build.py
import base64
read = lambda f: open(f, encoding='utf8').read()
p = read('tools/ma-tran/page.html')
p = p.replace('/*JSZIP*/', read('node_modules/jszip/dist/jszip.min.js').replace('</script', '<\\/script'))
p = p.replace('/*CORE*/', read('tools/ma-tran/core.js'))
tpl = 'MA TRẬN ĐỀ KIỂM TRA ĐỊNH KÌ - RÚT GỌN - CHUẨN CHỈNH.docx'
p = p.replace('/*TEMPLATE*/', base64.b64encode(open(tpl, 'rb').read()).decode())
open('public/ma-tran.html', 'w', encoding='utf8').write(p)
