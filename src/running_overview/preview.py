"""从设备所属适配器和 MAS 当前桌面分身按需读取一帧。"""

import asyncio
from io import BytesIO
from uuid import UUID

from auto_mas_core import (
    Config,
    DeviceStatus,
    EmulatorEntry,
    Plugin,
    PluginBusyError,
)
from auto_mas_core.adapters.game import is_deleted_device
from auto_mas_core.execution_session import connected_session_id, desktop_frames
from auto_mas_core.services import run_in_worker, wait_until_settled
from PIL import Image


def thumbnail(image: Image.Image) -> bytes:
    with image:
        image.thumbnail((480, 320), Image.Resampling.BILINEAR)
        with image.convert("RGB") as rgb, BytesIO() as output:
            rgb.save(output, "JPEG", quality=75)
            return output.getvalue()


def _can_preview(adapter, uid: UUID) -> bool:
    supports = getattr(adapter, "supports_preview", None)
    if not callable(supports) or not callable(getattr(adapter, "preview_frame", None)):
        return False
    try:
        return supports(uid)
    except (KeyError, OSError, RuntimeError, ValueError):
        # 单台实例被移除或本机截图组件不可用时，其余卡片仍然可以刷新。
        return False


async def _devices(game: EmulatorEntry) -> list[dict]:
    try:
        with Plugin.observe_game_adapter(game) as adapter:
            # 预览是适配器的可选能力。查询失败时仅按缓存列出在线设备，不打开帧源。
            query = getattr(adapter, "overview_statuses", None)
            statuses = None
            if callable(query):
                try:
                    statuses = await asyncio.wait_for(query(), timeout=5)
                except (OSError, RuntimeError, ValueError):
                    pass
            return [
                {
                    "key": f"{game.uid}/{device.uid}",
                    "installation": game.info.name,
                    "name": device.info.name,
                    "preview": statuses is not None
                    and _can_preview(adapter, device.uid),
                }
                for device in game.devices.values()
                if not is_deleted_device(device)
                and (
                    device.info.status
                    if statuses is None
                    else statuses.get(device.info.index)
                )
                == DeviceStatus.ONLINE
            ]
    except PluginBusyError:
        return []


async def list_targets() -> dict:
    groups = await asyncio.gather(
        *(
            _devices(game)
            for game in list(Config.GameConfig.values())
            if isinstance(game, EmulatorEntry)
        ),
        return_exceptions=True,
    )
    targets = []
    if (sid := connected_session_id()) is not None:
        targets.append(
            {"key": "desktop", "desktop": True, "sessionId": sid, "preview": True}
        )
    failed = False
    for group in groups:
        if isinstance(group, list):
            targets.extend(group)
        elif isinstance(group, Exception):
            failed = True
        else:
            raise group
    return {"targets": targets, "failed": failed}


async def device_frame(game_id: UUID, device_id: UUID) -> bytes:
    game = Config.GameConfig.get(game_id)
    if not isinstance(game, EmulatorEntry):
        raise KeyError(game_id)
    device = game.devices.get(device_id)
    if device is None or is_deleted_device(device):
        raise KeyError(device_id)
    with Plugin.observe_game_adapter(game) as adapter:
        if not _can_preview(adapter, device_id):
            raise NotImplementedError

        async def capture() -> bytes:
            image = await adapter.preview_frame(device_id)
            return await run_in_worker(lambda: thumbnail(image))

        # 原生采集退出后再归还调用门，插件停用可安全释放设备。
        data = await wait_until_settled(asyncio.create_task(capture()))
        if (
            Config.GameConfig.get(game_id) is not game
            or game.devices.get(device_id) is not device
            or is_deleted_device(device)
        ):
            raise KeyError(device_id)
        return data


class DesktopReader:
    """复用子会话采集进程。停读后不再采集，短暂空闲后或停用插件时释放进程。"""

    def __init__(self):
        self._lock = asyncio.Lock()
        self._session = None
        self._frames = None
        self._idle = None

    async def _drop(self):
        reader, self._frames = self._frames, None
        self._session = None
        if reader is not None:
            await reader.aclose()

    async def _expire(self):
        await asyncio.sleep(3)
        async with self._lock:
            self._idle = None
            await self._drop()

    async def read(self, session: int) -> bytes:
        async with self._lock:
            if self._idle is not None:
                self._idle.cancel()
                self._idle = None
            if self._session != session:
                await self._drop()
            if self._frames is None:
                self._frames = desktop_frames(session)
                self._session = session
            try:
                data = await anext(self._frames)
            except BaseException:
                await self._drop()
                raise
            self._idle = asyncio.create_task(self._expire())
            return data

    async def close(self):
        async with self._lock:
            if self._idle is not None:
                self._idle.cancel()
                self._idle = None
            await self._drop()
