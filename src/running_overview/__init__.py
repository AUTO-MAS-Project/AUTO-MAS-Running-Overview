"""工具页的运行总览面板与预览对象偏好。"""

from typing import Annotated, cast
from uuid import UUID

from auto_mas_core import (
    ConfigGroup,
    ExtensionPlugin,
    PluginConfig,
    UiVisibility,
    config_manager,
    plugin_route,
    ui,
)
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field, ValidationError, field_validator


class PreviewPreferences(ConfigGroup):
    hidden: Annotated[list[str], ui(visibility=UiVisibility.HIDE)] = Field(
        default_factory=list
    )


class OverviewConfig(PluginConfig):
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


class RunningOverview(ExtensionPlugin):
    config_class = OverviewConfig

    @plugin_route("/preferences")
    def preferences(self) -> list[str]:
        return list(cast(OverviewConfig, self.config).preview.hidden)

    @plugin_route("/preferences", methods=["POST"])
    async def select(self, request: Request) -> list[str]:
        try:
            change = Selection.model_validate_json(await request.body())
        except ValidationError as exc:
            raise HTTPException(422, "Invalid preview selection") from exc
        config = cast(OverviewConfig, self.config)
        async with config_manager.transaction():
            hidden = set(config.preview.hidden)
            if change.enabled:
                hidden.discard(change.key)
            else:
                hidden.add(change.key)
            config.preview.hidden = sorted(hidden)
            await config.commit()
        return self.preferences()


PLUGIN = RunningOverview
