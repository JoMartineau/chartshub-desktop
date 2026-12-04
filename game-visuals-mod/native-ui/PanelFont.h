#pragma once

#include <string_view>

// ReShade owns the shared atlas and may rebuild it after a style change.
// Use its existing fonts without storing a pointer between frames.
inline ImFont *findPanelCjkFont(std::string_view locale = {})
{
    const auto *atlas = ImGui::GetIO().Fonts;
    if (!atlas) return nullptr;

    constexpr ImWchar japanese[] = {0x3072, 0x3089, 0x30AB, 0x30CA, 0x8A2D, 0x5B9A};
    constexpr ImWchar chinese[] = {0x8BBE, 0x7F6E, 0x8BED, 0x8A00, 0x7F16, 0x8F91};
    auto supports = [&](ImFont *font) {
        if (!font) return false;
        if (locale != "zh-Hans")
            for (ImWchar c : japanese)
                if (!font->IsGlyphInFont(c)) return false;
        if (locale != "ja")
            for (ImWchar c : chinese)
                if (!font->IsGlyphInFont(c)) return false;
        return true;
    };

    auto *current = ImGui::GetFont();
    if (supports(current)) return current;
    for (auto *font : atlas->Fonts)
        if (font != current && supports(font)) return font;
    return nullptr;
}
