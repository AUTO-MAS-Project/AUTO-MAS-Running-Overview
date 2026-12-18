"""运行总览工具配置、设备预览和桌面分身会话的回归测试。"""

from contextlib import nullcontext
from io import BytesIO
from unittest.mock import AsyncMock

import pytest
from app.core.plugin.extensions import ToolPluginRuntime
from app.models.config import PluginRecord
from auto_mas_core import (
    Config,
    ConfigCollection,
    DeviceStatus,
    EmulatorDeviceEntry,
    EmulatorEntry,
    Plugin,
    ToolEntry,
    ToolPlugin,
)
from auto_mas_core.execution_session import SessionUnavailable
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image

from running_overview import PLUGIN, preview


@pytest.mark.asyncio
async def test_preferences_follow_tool_lifecycle(monkeypatch):
    """仅工具实例保存预览选择；停用后再启用从默认值开始。"""
    assert issubclass(PLUGIN, ToolPlugin)
    assert PLUGIN.config_class is None
    tools = ConfigCollection[ToolEntry].build([])
    await tools.activate()
    monkeypatch.setattr(Config, "ToolConfig", tools)
    monkeypatch.setattr(Plugin, "tool_types", {})
    record = PluginRecord.build(info={"plugin_name": "running_overview"})
    await record.activate()
    plugin = PLUGIN(record=record)
    plugin.bind_runtime(ToolPluginRuntime(plugin))
    await plugin.system_enable()
    (tool,) = plugin.instances()
    assert plugin.preferences() == []
    app = FastAPI()
    app.post("/preferences")(plugin.select)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        hidden = {"key": "desktop", "enabled": False}
        assert (await client.post("/preferences", json=hidden)).json() == ["desktop"]
        assert tool.preview.hidden == ["desktop"]
        assert (
            await client.post("/preferences", json={"key": "bad", "enabled": True})
        ).status_code == 422
        ticket = await tool.lock_x()
        try:
            result = await client.post(
                "/preferences", json={"key": "desktop", "enabled": True}
            )
            assert result.status_code == 409
            assert plugin.preferences() == ["desktop"]
        finally:
            await tool.unlock(ticket)
    await plugin.system_disable()
    assert tool.uid not in tools
    await plugin.system_enable()
    assert plugin.preferences() == []
    await plugin.system_disable()


@pytest.mark.asyncio
async def test_missing_or_failed_adapter_uses_cached_status(monkeypatch):
    game = EmulatorEntry.build()
    await game.activate()
    uid = game.devices.add(
        EmulatorDeviceEntry,
        payload={"info": {"index": "1", "status": DeviceStatus.ONLINE}},
    )
    game.devices.add(EmulatorDeviceEntry, payload={"info": {"index": "2"}})
    await game.devices.commit()
    monkeypatch.setattr(Config, "GameConfig", {game.uid: game})
    monkeypatch.setattr(preview, "connected_session_id", lambda: None)
    adapter = object()
    monkeypatch.setattr(
        Plugin, "observe_game_adapter", lambda game: nullcontext(adapter)
    )
    targets = await preview.list_targets()
    (target,) = targets["targets"]
    assert target["key"] == f"{game.uid}/{uid}"
    assert not target["preview"]
    with pytest.raises(NotImplementedError):
        await preview.device_frame(game.uid, uid)

    class Adapter:
        overview_statuses = AsyncMock(side_effect=TimeoutError)
        preview_frame = AsyncMock()

        def supports_preview(self, device):
            return device == uid

    adapter = Adapter()
    assert await preview.list_targets() == targets
    adapter.overview_statuses.side_effect = None
    adapter.overview_statuses.return_value = {"1": DeviceStatus.ONLINE}
    assert (await preview.list_targets())["targets"][0]["preview"]
    adapter.preview_frame.assert_not_awaited()
    adapter.preview_frame.return_value = Image.new("RGB", (960, 640))
    data = await preview.device_frame(game.uid, uid)
    adapter.preview_frame.assert_awaited_once_with(uid)
    with Image.open(BytesIO(data)) as image:
        assert image.format == "JPEG"
        assert image.size == (480, 320)


@pytest.mark.asyncio
async def test_desktop_session_change_closes_reader(monkeypatch):
    closed = []

    async def frames(sid):
        try:
            if sid == 2:
                raise SessionUnavailable("connection changed")
            yield b"image"
        finally:
            closed.append(sid)

    monkeypatch.setattr(preview, "desktop_frames", frames)
    plugin = PLUGIN()
    await plugin.on_enable()
    app = FastAPI()
    app.post("/frame")(plugin.frame)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:

            async def read(sid):
                return await client.post(
                    "/frame", json={"key": "desktop", "sessionId": sid}
                )

            assert (await read(1)).json() == {"jpeg": "aW1hZ2U="}
            assert (await read(2)).status_code == 409
            assert closed == [1, 2]
            assert (await read(3)).json() == {"jpeg": "aW1hZ2U="}
    finally:
        await plugin.on_disable()
    assert closed == [1, 2, 3]
