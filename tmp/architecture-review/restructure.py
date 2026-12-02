from pathlib import Path
p=Path('docs/系统架构设计说明文档.md')
s=p.read_text()
Path('tmp/architecture-review/before-restructure.md').write_text(s)
print(len(s))
