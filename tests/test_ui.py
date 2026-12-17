"""验证运行总览原生前端产物挂载、tools 绑定与 wheel 分发。"""

import os
import subprocess
from pathlib import Path
from shutil import copy2, copytree
from zipfile import ZipFile

import pytest
from app.api import plugin_router
from app.core import Config, Plugin
from app.models.config import PluginRecord, PluginRegistryCollection
from app.plugin.calls import CallGate
from app.plugin.frontend import MountedFrontend
from app.plugin.http import HttpRegistry
from app.plugin.types import PluginState
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

import running_overview

NAME = "running_overview"
SOURCE = Path(__file__).resolve().parents[1]
PACKAGE = Path(running_overview.__file__).resolve().parent
UI = PACKAGE / "ui"


def test_panel_javascript():
    for path in sorted(UI.glob("*.js")):
        subprocess.run(["node", "--check", str(path)], check=True)


@pytest.mark.asyncio
async def test_native_overview_panel_served(monkeypatch):
    registry = PluginRegistryCollection.build()
    await registry.activate()
    record_uid = registry.add(
        PluginRecord,
        payload={"info": {"plugin_name": NAME, "state": PluginState.ENABLED}},
    )
    await registry.commit()
    monkeypatch.setattr(Config, "plugin_registry", registry)
    gate = CallGate()
    monkeypatch.setitem(Plugin._calls, registry[record_uid].uid, gate)
    frontend = MountedFrontend.load(PACKAGE, NAME, None, None, gate)
    assert frontend is not None
    assert frontend.diagnostics == []
    assert [(b.surface, b.page) for b in frontend.bindings] == [("tools", "overview")]

    page_info = frontend.pages["overview"]["web"]
    assert page_info.panelApi == 2
    assert page_info.entry == "overview.js"
    assert page_info.styles == ["overview.css"]

    app = FastAPI()
    app.include_router(plugin_router)
    http = HttpRegistry()
    monkeypatch.setattr(Plugin, "http", http)
    http.bind_app(app)
    mount = http.mount(NAME, [], frontend=frontend, gate=gate)

    root = f"{mount.prefix}/ui/{frontend.revision}"
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        js_resp = await client.get(f"{root}/overview.js")
        assert js_resp.status_code == 200
        assert js_resp.headers["Content-Type"].startswith("text/javascript")
        assert "__AUTO_MAS_PLUGIN_MODULE__" in js_resp.text
        assert "__AUTO_MAS_HOST__" in js_resp.text

        css_resp = await client.get(f"{root}/overview.css")
        assert css_resp.status_code == 200
        assert css_resp.headers["Content-Type"].startswith("text/css")

        assert (await client.get(f"{root}/overview.html")).status_code == 404


def test_wheel_contains_ui_and_locales(monkeypatch, tmp_path):
    if os.environ.get("GITHUB_ACTIONS") == "true":
        # CI 核对宿主实际安装的那份 wheel，避免重新打包掩盖制品缺失。
        [wheel] = (SOURCE / "dist").glob("*.whl")
    else:
        from setuptools.build_meta import build_wheel

        sources = tmp_path / "sources"
        sources.mkdir()
        for filename in ("pyproject.toml", "README.md", "LICENSE"):
            copy2(SOURCE / filename, sources)
        copytree(SOURCE / "src" / NAME, sources / "src" / NAME)
        with monkeypatch.context() as patch:
            patch.chdir(sources)
            wheel = tmp_path / build_wheel(str(tmp_path))

    with ZipFile(wheel) as archive:
        names = set(archive.namelist())
        required = {
            f"{NAME}/ui/manifest.json",
            f"{NAME}/ui/overview.js",
            f"{NAME}/ui/overview.css",
            f"{NAME}/i18n/zh_CN.json",
            f"{NAME}/i18n/en.json",
            f"{NAME}/i18n/ja.json",
        }
        assert required <= names
        assert f"{NAME}/ui/overview.html" not in names
