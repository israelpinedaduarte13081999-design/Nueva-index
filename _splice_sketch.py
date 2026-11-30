import io

p = r"c:\Users\israe\Nueva index\sketch.html"
t = io.open(p, encoding="utf-8").read()
marker = "<script>\n    (function(){\n      const DOC_ID={{ doc_id|tojson }};\n      const INMUTABLE={{ inmutable|tojson }};\n      const GRID=12;"
a = t.index(marker)
b = t.index("</script>", a)
nuevo = io.open(r"c:\Users\israe\Nueva index\_sketch_new_script.js", encoding="utf-8").read()
nuevo = nuevo.replace("__DOC_ID__", "{{ doc_id|tojson }}").replace("__INMUTABLE__", "{{ inmutable|tojson }}")
for bad in ("{%", "{#"):
    assert bad not in nuevo, bad
assert nuevo.count("{{") == 2, nuevo.count("{{")
t = t[:a] + "<script>\n" + nuevo + "  " + t[b:]
io.open(p, "w", encoding="utf-8", newline="\n").write(t)
print("ok", len(t))
