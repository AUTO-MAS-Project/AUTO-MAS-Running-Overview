"""工具页的运行总览面板与预览对象偏好。"""

import base64
from typing import Annotated, cast
from uuid import UUID

from auto_mas_core import (
    ConfigGroup,
    PluginBusyError,
    ToolDecl,
    ToolEntry,
    ToolPlugin,
    UiVisibility,
    config_manager,
    plugin_route,
    ui,
)
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field, ValidationError, field_validator

from .preview import DesktopReader, device_frame, list_targets


class FrameRequest(BaseModel):
    key: str = Field(max_length=80)
    sessionId: int | None = Field(default=None, gt=0, le=0xFFFFFFFE, strict=True)


class PreviewPreferences(ConfigGroup):
    hidden: Annotated[list[str], ui(visibility=UiVisibility.HIDE)] = Field(
        default_factory=list
    )


class RunningOverviewTool(ToolEntry):
    preview: PreviewPreferences = Field(default_factory=PreviewPreferences)


class Selection(BaseModel):
    key: str = Field(max_length=80)
    enabled: bool = Field(strict=True)

    @field_validator("key")
    @classmethod
    def target_key(cls, key: str) -> str:
        if key == "desktop":
            return key
        game_id, device_id = key.split("/")
        return f"{UUID(game_id)}/{UUID(device_id)}"


class RunningOverview(ToolPlugin):
    tool_type_key = "running_overview"
    decl = ToolDecl(tool_class=RunningOverviewTool)

    @property
    def _tool(self) -> RunningOverviewTool:
        (entry,) = self.instances()
        return cast(RunningOverviewTool, entry)

    async def on_enable(self):
        self._desktop = DesktopReader()

    async def on_disable(self):
        await self._desktop.close()

    async def on_teardown(self):
        await self._desktop.close()

    @plugin_route("/targets", local_tool=True)
    async def targets(self) -> dict:
        return await list_targets()

    @plugin_route("/frame", methods=["POST"], local_tool=True)
    async def frame(self, request: Request) -> dict[str, str]:
        try:
            target = FrameRequest.model_validate_json(await request.body())
            if target.key == "desktop":
                if target.sessionId is None:
                    raise ValueError("missing session")
                data = await self._desktop.read(target.sessionId)
            else:
                game_id, device_id = target.key.split("/")
                game, device = UUID(game_id), UUID(device_id)
                data = await device_frame(game, device)
        except (ValidationError, ValueError) as exc:
            raise HTTPException(422, "Invalid preview target") from exc
        except KeyError as exc:
            raise HTTPException(404, "Target removed") from exc
        except (
            OSError,
            EOFError,
            StopAsyncIteration,
            PluginBusyError,
            RuntimeError,
        ) as exc:
            raise HTTPException(409, "Preview unavailable") from exc
        return {"jpeg": base64.b64encode(data).decode("ascii")}

    @plugin_route("/preferences")
    def preferences(self) -> list[str]:
        return list(self._tool.preview.hidden)

    @plugin_route("/preferences", methods=["POST"])
    async def select(self, request: Request) -> list[str]:
        try:
            change = Selection.model_validate_json(await request.body())
        except ValidationError as exc:
            raise HTTPException(422, "Invalid preview selection") from exc
        config = self._tool
        if config.is_locked:
            raise HTTPException(409, "Preview settings locked")
        async with config_manager.transaction():
            hidden = set(config.preview.hidden)
            if change.enabled:
                hidden.discard(change.key)
            else:
                hidden.add(change.key)
            config.preview.hidden = sorted(hidden)
            await config.commit()
        return self.preferences()
