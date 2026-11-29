"""用宿主的隔离 Playwright 入口运行本插件的 wheel 集成用例。"""

import argparse
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", type=Path, help="AUTO-MAS 源码目录")
    parser.add_argument("wheel", type=Path, help="本插件的 wheel 文件")
    args = parser.parse_args()
    frontend = args.host.resolve(strict=True) / "frontend"
    wheel = args.wheel.resolve(strict=True)
    yarn = shutil.which("yarn")
    if yarn is None:
        parser.error("找不到 yarn")
    source = Path(__file__).with_name("overview.pw.ts")
    # 宿主测试从这里解析共享 fixtures 和同一版本的 Playwright。
    with NamedTemporaryFile(
        dir=frontend / "e2e", prefix="running-overview-", suffix=".pw.ts", delete=False
    ) as staged:
        test = Path(staged.name)
    try:
        shutil.copyfile(source, test)
        env = {**os.environ, "AUTO_MAS_E2E_EXTRA_WHEELS": str(wheel)}
        return subprocess.run(
            [yarn, "e2e", test.name], cwd=frontend, env=env, check=False
        ).returncode
    finally:
        test.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
