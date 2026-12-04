// Exercises the actual addon queue, metadata, cache and freshness helpers.
// No ReShade runtime, game process, installation or user files are opened.
#include "../game-visuals-mod/native-ui/VisualsOverlay.cpp"
#include <cassert>
#include <iostream>

static std::optional<std::string> livePreference;

extern "C" __declspec(dllexport) bool ReShadeGetConfigValue(void *, reshade::api::effect_runtime *, const char *section,
    const char *key, char *value, size_t *size)
{
    if (std::string_view(section) != "CHARTSHUB_VISUALS" || std::string_view(key) != "ApplyLive" || !livePreference)
        return false;
    const auto length = livePreference->size() + 1;
    assert(*size >= length);
    std::memcpy(value, livePreference->c_str(), length);
    *size = length;
    return true;
}

extern "C" __declspec(dllexport) void ReShadeSetConfigValue(void *, reshade::api::effect_runtime *, const char *section,
    const char *key, const char *value)
{
    assert(std::string_view(section) == "CHARTSHUB_VISUALS" && std::string_view(key) == "ApplyLive");
    livePreference = value;
}

int main()
{
    assert(std::size(categories) == 10 && std::size(categoryLabels) == 10);
    assert(std::string(categories[8]) == "logo" && std::string(categoryLabels[8]) == "Logo Clone Hero");
    assert(std::string(categories[9]) == "section" && std::string(categoryLabels[9]) == "En-tetes des sections");
    reportedOpen = requestedOpen = false; localOpen = visibilityPending = cursorChanged = false;
    const auto snapshotsBefore = renderSnapshots.load();
    draw(nullptr); draw(nullptr);
    assert(renderSnapshots == snapshotsBefore);
    reshade::internal::get_reshade_module_handle(GetModuleHandleW(nullptr));
    loadPanelPreferences(nullptr);
    assert(applyLive && !livePreference);
    applyLive = false;
    saveApplyLive(nullptr);
    assert(livePreference == "0");
    panelPreferencesLoaded = false;
    applyLive = true;
    loadPanelPreferences(nullptr);
    assert(!applyLive);
    applyLive = true;
    saveApplyLive(nullptr);
    assert(livePreference == "1");
    panelPreferencesLoaded = false;
    applyLive = false;
    loadPanelPreferences(nullptr);
    assert(applyLive);
    wchar_t testFile[MAX_PATH]{};
    assert(GetTempFileNameW(L".", L"cui", 0, testFile));
    auto writeTestState = [&](const char *extra) {
        std::ofstream file(testFile, std::ios::binary | std::ios::trunc);
        file << json({ { "protocol", 1 }, { "processId", GetCurrentProcessId() }, { "test", extra } }).dump();
    };
    FileStamp stamp; json read;
    const auto parsesBefore = fileParses.load(), skippedBefore = unchangedFiles.load();
    writeTestState("first");
    assert(readState(testFile, read, stamp));
    assert(!readState(testFile, read, stamp));
    assert(fileParses == parsesBefore + 1 && unchangedFiles == skippedBefore + 1);
    writeTestState("changed size");
    assert(readState(testFile, read, stamp));
    assert(fileParses == parsesBefore + 2);
    assert(DeleteFileW(testFile));
    const std::string session = "12345678-1234-4234-8234-123456789abc";
    const std::string connection = "32345678-1234-4234-8234-123456789abc";
    json editor = { { "sessionId", session }, { "connectionId", connection }, { "writtenAt", epochMilliseconds() }, { "draft", json::object() },
        { "native", { { "connected", true }, { "capabilities", { "elements.text.color", "elements.note", "elements.text.opacity", "elements.section.color", "elements.section.colorMode" } } } } };
    json state = { { "sessionId", session } };
    assert(editorReady(editor, state));
    assert(supports(editor, "elements.text.color"));
    assert(!supports(editor, "elements.text.secondaryColor"));
    assert(supports(editor, "elements.note.color"));
    assert(!supports(editor, "elements.notebox.color"));
    assert(supports(editor, "elements.section.color") && supports(editor, "elements.section.colorMode"));
    assert(!supports(editor, "elements.section.scale") && !supports(editor, "elements.section.opacity"));
    editor["writtenAt"] = epochMilliseconds() - 12001;
    assert(!editorReady(editor, state));
    editor["writtenAt"] = epochMilliseconds();
    state["sessionId"] = "22345678-1234-4234-8234-123456789abc";
    assert(!editorReady(editor, state)); state["sessionId"] = session;
    editor["native"]["connected"] = false;
    assert(!editorReady(editor, state)); editor["native"]["connected"] = true;

    assert(queueCommand(editor, "gameEditor.updateElement", { { "element", "text" }, { "patch", { { "color", "#ffffff" } } } }));
    assert(actions.size() == 1);
    const auto command = actions.front();
    GUID id{};
    const auto idText = stringValue(command, "id");
    assert(idText.size() == 36);
    assert(command["value"]["sessionId"] == session && command["value"]["applyLive"] == true);
    assert(command["value"]["connectionId"] == connection);
    assert(command["value"]["command"] == "gameEditor.updateElement");
    assert(command["value"]["payload"]["patch"]["color"] == "#ffffff");
    assert(std::llabs(command["value"]["issuedAt"].get<long long>() - epochMilliseconds()) < 1000);
    assert(pendingProblem(command, 1000, 1001, epochMilliseconds(), session) == 0);
    assert(pendingProblem(command, 1000, 9000, epochMilliseconds(), session) == 3);
    assert(pendingProblem(command, 1000, 1001, epochMilliseconds(), "other-session") == 2);
    assert(pendingProblem(command, 1000, 1001, epochMilliseconds(), session, "other-connection") == 2);
    assert(pendingProblem(command, 1000, 1001, epochMilliseconds(), session, connection) == 0);
    SendClock clock; clock.start(1000);
    clock.retry(3000); clock.retry(5000); clock.retry(7000);
    assert(clock.first == 1000 && clock.last == 7000);
    assert(pendingProblem(command, clock.first, 8999, epochMilliseconds(), session, connection) == 0);
    assert(pendingProblem(command, clock.first, 9000, epochMilliseconds(), session, connection) == 3);
    auto expired = command; expired["value"]["issuedAt"] = epochMilliseconds() - 30001;
    assert(pendingProblem(expired, 1000, 1001, epochMilliseconds(), session) == 1);
    expired["value"]["issuedAt"] = epochMilliseconds() + 1001;
    assert(pendingProblem(expired, 1000, 1001, epochMilliseconds(), session) == 1);

    queueCommand(editor, "gameEditor.updateElement", { { "element", "text" }, { "patch", { { "color", "#ff0000" } } } });
    assert(actions.size() == 1 && actions.back()["value"]["payload"]["patch"]["color"] == "#ff0000");
    queueCommand(editor, "gameEditor.apply");
    queueCommand(editor, "gameEditor.updateElement", { { "element", "text" }, { "patch", { { "color", "#00ff00" } } } });
    assert(actions.size() == 3);
    assert(actions[0]["value"]["payload"]["patch"]["color"] == "#ff0000");
    assert(actions[1]["value"]["command"] == "gameEditor.apply");
    assert(actions[2]["value"]["payload"]["patch"]["color"] == "#00ff00");
    queueAction("togglePanel");
    queueAction("restoreOriginal");
    assert(restoreRequested && actions.size() == 2);
    assert(actions.front()["action"] == "restoreOriginal" && actions.back()["action"] == "togglePanel");
    actions.clear(); restoreRequested = false;

    LocalValue slider; slider.initialized = slider.dirty = true; slider.value = .25;
    applyLive = true;
    editElement(editor, "text", "opacity", slider, false);
    assert(actions.size() == 1);
    slider.value = .75;
    editElement(editor, "text", "opacity", slider, false);
    assert(actions.size() == 1 && actions.front()["value"]["payload"]["patch"]["opacity"] == .25);
    editElement(editor, "text", "opacity", slider, true);
    assert(actions.size() == 1 && actions.front()["value"]["payload"]["patch"]["opacity"] == .75);
    actions.clear();
    applyLive = false; slider.value = 1;
    editElement(editor, "text", "opacity", slider, false);
    assert(actions.empty());
    editElement(editor, "text", "opacity", slider, true);
    assert(actions.size() == 1 && actions.front()["value"]["applyLive"] == false);

    actions.clear();
    applyLive = true;
    const char *colorKeys[] = { "lightningColor", "starPowerColor", "starPowerMeterColor", "starPowerNoteColor", "starPowerSustainColor" };
    const char *colorValues[] = { "#113355", "#557799", "#009944", "#ee2288", "#8844cc" };
    assert(std::size(starPowerColors) == std::size(colorKeys) && std::size(starPowerColors) == std::size(colorValues));
    assert(std::string_view(tr(starPowerColors[4].second)) == "Star Power sustain trail color");
    for (size_t index = 0; index < std::size(starPowerColors); ++index)
    {
        const auto key = starPowerColors[index].first;
        assert(std::string_view(key) == colorKeys[index]);
        auto &color = localValue(key, nullptr);
        color.value = colorValues[index];
        color.dirty = true;
        updateThemeOption(editor, key, color, true);
    }
    assert(actions.size() == std::size(starPowerColors));
    for (size_t index = 0; index < actions.size(); ++index)
    {
        const auto &patch = actions[index]["value"]["payload"]["patch"];
        assert(patch.size() == 1 && patch[colorKeys[index]] == colorValues[index]);
    }
    assert(queueOptionReset(editor, starPowerColors[2].first));
    assert(actions.back()["value"]["payload"]["path"] == "starPowerMeterColor");
    assert(drafts.count("starPowerMeterColor") == 0 && drafts.count("starPowerNoteColor") == 1);
    assert(queueOptionReset(editor, starPowerColors[4].first));
    assert(actions.back()["value"]["payload"]["path"] == "starPowerSustainColor");
    assert(drafts.count("starPowerSustainColor") == 0 && drafts.count("starPowerNoteColor") == 1 && drafts.count("lightningColor") == 1);

    actions.clear();
    const char *activeColorKeys[] = { "all", "flame", "spark", "sustain", "lightning", "glow", "meter", "note", "fret", "highway", "hud" };
    assert(std::size(activeStarPowerColors) == std::size(activeColorKeys));
    editor["native"]["capabilities"].push_back("starPowerActiveColors");
    assert(std::string_view(tr(activeStarPowerColors[0].second)) == "Common color");
    for (size_t index = 0; index < std::size(activeColorKeys); ++index)
    {
        const auto key = activeStarPowerColors[index].first;
        const auto path = std::string("starPowerActiveColors.") + key;
        assert(std::string_view(key) == activeColorKeys[index] && supports(editor, path));
        auto &color = localValue(path, nullptr);
        assert(color.value.is_null());
        updateGlobal(editor, "starPowerActiveColors", key, color, true);
        assert(actions.size() == index);
        const char *hex = index == 0 ? "#445599" : "#aa3300";
        color.value = hex;
        color.dirty = true;
        updateGlobal(editor, "starPowerActiveColors", key, color, true);
        assert(actions.size() == index + 1 && mutationKey(actions.back()) == "theme." + path);
        const auto &patch = actions.back()["value"]["payload"]["patch"];
        assert(patch.size() == 1 && patch["starPowerActiveColors"].size() == 1 && patch["starPowerActiveColors"][key] == hex);
    }
    assert(queueOptionReset(editor, "starPowerActiveColors.sustain"));
    assert(actions.back()["value"]["payload"]["path"] == "starPowerActiveColors.sustain");
    assert(drafts.count("starPowerActiveColors.sustain") == 0 && drafts.count("starPowerActiveColors.all") == 1
        && drafts.count("starPowerActiveColors.lightning") == 1 && drafts.count("lightningColor") == 1);

    actions.clear();
    editor["native"]["capabilities"].push_back("hudLayout.score");
    editor["native"]["capabilities"].push_back("highwayLines.measureMarkers.opacity");
    for (const auto &field : hudLayoutFields)
        if (std::string_view(field.key) == "x" || std::string_view(field.key) == "y")
            assert(field.minimum == -100 && field.maximum == 100 && field.initial == 0);
    assert(supports(editor, "hudLayout.score.visible") && !supports(editor, "hudLayout.combo.visible"));
    assert(supports(editor, "highwayLines.measureMarkers.opacity") && !supports(editor, "highwayLines.measureMarkers.thickness"));
    auto &layout = localValue("hudLayout.score.x", 0);
    layout.value = -100;
    layout.dirty = true;
    updateLayoutField(editor, "hudLayout", "score", "x", layout, true);
    auto &gridOpacity = localValue("highwayLines.measureMarkers.opacity", 100);
    gridOpacity.value = 45;
    gridOpacity.dirty = true;
    updateLayoutField(editor, "highwayLines", "measureMarkers", "opacity", gridOpacity, true);
    assert(actions.size() == 2 && mutationKey(actions.front()) == "theme.hudLayout.score.x"
        && actions.front()["value"]["payload"]["patch"]["hudLayout"]["score"]["x"] == -100);
    assert(mutationKey(actions.back()) == "theme.highwayLines.measureMarkers.opacity"
        && actions.back()["value"]["payload"]["patch"]["highwayLines"]["measureMarkers"]["opacity"] == 45);
    assert(queueOptionReset(editor, "hudLayout.score.x"));
    assert(actions.back()["value"]["payload"]["path"] == "hudLayout.score.x");
    assert(drafts.count("hudLayout.score.x") == 0 && drafts.count("highwayLines.measureMarkers.opacity") == 1);
    actions.clear();
    assert(std::string_view(hudLayoutTargets[4].key) == "songProgress");
    assert(std::string_view(tr(hudLayoutTargets[4].label)) == "Song progress");
    assert(std::string_view(tr("Bord gauche")) == "Left edge" && std::string_view(tr("Bord droit")) == "Right edge");
    auto &songOffset = localValue("hudLayout.songProgress.x", 0);
    auto &songColor = localValue("hudLayout.songProgress.color", nullptr);
    songOffset.value = 100;
    songColor.value = "#ff5a53";
    songOffset.dirty = songColor.dirty = true;
    updateLayoutField(editor, "hudLayout", "songProgress", "x", songOffset, true);
    updateLayoutField(editor, "hudLayout", "songProgress", "color", songColor, true);
    assert(actions.size() == 2 && mutationKey(actions[0]) == "theme.hudLayout.songProgress.x"
        && mutationKey(actions[1]) == "theme.hudLayout.songProgress.color");
    assert(queueOptionReset(editor, "hudLayout.songProgress.color") && drafts.count("hudLayout.songProgress.x") == 1);

    actions.clear();
    assert(std::string_view(tr("Couleur de la progression des étoiles")) == "Star progress color");
    assert(std::string_view(tr("Couleur du chiffre dans l’étoile")) == "Star number color");
    const std::pair<const char *, const char *> starColors[] = { { "progressColor", "#38ddff" }, { "numberColor", "#ff5fa8" } };
    for (const auto &[field, color] : starColors)
    {
        auto &option = localValue(std::string("hudLayout.stars.") + field, nullptr);
        option.value = color;
        option.dirty = true;
        updateLayoutField(editor, "hudLayout", "stars", field, option, true);
    }
    assert(actions.size() == 2 && actions[0]["value"]["payload"]["patch"]["hudLayout"]["stars"]["progressColor"] == "#38ddff"
        && actions[1]["value"]["payload"]["patch"]["hudLayout"]["stars"]["numberColor"] == "#ff5fa8");
    assert(queueOptionReset(editor, "hudLayout.stars.progressColor") && drafts.count("hudLayout.stars.numberColor") == 1);

    actions.clear();
    assert(queueCommand(editor, "gameEditor.selectProfile", { { "id", "mon-profil" } }));
    const auto &profileSelection = actions.back()["value"];
    assert(profileSelection["command"] == "gameEditor.selectProfile");
    assert(profileSelection["payload"] == json({ { "id", "mon-profil" } }));
    assert(profileSelection["applyLive"] == true && mutationKey(actions.back()).empty());
    actions.clear();

    auto &cached = localValue("test.color", "#111111");
    cached.value = "#222222"; cached.dirty = true; cached.submitted = GetTickCount64();
    assert(localValue("test.color", "#111111").value == "#222222");
    assert(!localValue("test.color", "#222222").dirty);
    float rgb[3]{};
    assert(decodeColor("#ff0080", rgb) && rgb[0] == 1 && rgb[1] == 0 && std::fabs(rgb[2] - 128.f / 255) < .0001);
    assert(!decodeColor("invalid", rgb));
    assert(sameValue(.5, .50001) && !sameValue("#ff0000", "#00ff00"));
    assert(serializeAppearance(parseAppearance("")) == "navy:default");
    assert(serializeAppearance(parseAppearance("unrecognized:#0080FF")) == "navy:default");
    assert(serializeAppearance(parseAppearance("light:#00000z")) == "light:default");
    const auto savedAppearance = parseAppearance("graphite:#0080FF");
    assert(savedAppearance.preset == 1 && savedAppearance.customAccent.has_value());
    assert(serializeAppearance(savedAppearance) == "graphite:#0080ff");
    auto restoredLight = parseAppearance("light:#000000");
    assert(restoredLight.customAccent.has_value() && restoredLight.accent().x == 0.f);
    restoredLight.customAccent.reset();
    assert(serializeAppearance(restoredLight) == "light:default" && restoredLight.accent().z > 0.f);
    std::cout << "PASS: closed panel zero snapshots; unchanged file skipped; native capability boundaries, command metadata, coalescing barriers, restore priority, expiry/session/timeout, 8Hz throttle, final flush, local echo cache, independent Star Power edits, active color overrides, user profile selection and saved panel appearance.\n";
    return 0;
}
