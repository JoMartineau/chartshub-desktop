#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <objbase.h>
#include <imgui.h>
#include <reshade.hpp>
#include <nlohmann/json.hpp>
#include <atomic>
#include <deque>
#include <fstream>
#include <memory>
#include <mutex>
#include <string>
#include <cstdio>
#include <iterator>
#include <unordered_map>
#include <cmath>
#include <algorithm>
#include <chrono>
#include <cstring>
#include "PanelFont.h"
#include "PanelMessages.h"
#include <optional>
#include <string_view>

using json = nlohmann::json;
extern "C" __declspec(dllexport) const char *NAME = "ChartsHub Game Visuals";
extern "C" __declspec(dllexport) const char *DESCRIPTION = "ChartsHub - Tableau de bord (F10).";
static std::wstring statePath, editorPath, actionPath;
static std::mutex snapshotMutex, actionMutex;
static std::shared_ptr<const json> snapshot, editorSnapshot;
static std::deque<json> actions;
static HANDLE stopEvent = nullptr, wakeEvent = nullptr, workerHandle = nullptr;
static std::atomic<bool> started{false};
static std::atomic<bool> reportedOpen{false}, requestedOpen{false};
static std::atomic<unsigned long long> fileParses{0}, unchangedFiles{0}, renderSnapshots{0};
static bool localOpen = false, haveState = false, cursorChanged = false, previousCursor = false;
static bool visibilityPending = false, desiredOpen = false;
static int selectedElement = 0;
static constexpr const char *categories[] = { "note", "fret", "highway", "drum", "hud", "text", "menu", "background", "logo", "section" };
static constexpr const char *categoryLabels[] = { "Notes", "Boutons / frettes", "Highway", "Batterie", "Score et jauges", "Textes", "Menus", "Arriere-plan", "Logo Clone Hero", "En-tetes des sections" };
struct LocalValue
{
    json value;
    bool initialized = false, dirty = false;
    ULONGLONG submitted = 0;
    json sent;
};
static std::unordered_map<std::string, LocalValue> drafts;
static std::unordered_map<std::string, ULONGLONG> lastEdits;
static std::string pendingPaletteReset;
static ULONGLONG paletteResetAt = 0;
static std::string draftProfile, draftSession, draftConnection;
static bool applyLive = true;
static std::atomic<bool> queueFull{false};
static std::atomic<bool> restoreRequested{false};
static std::atomic<int> transportProblem{0};
static char profileName[241]{};
static bool profileNameInitialized = false;

static long long epochMilliseconds()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}

static std::string stringValue(const json &value, const char *property, const std::string &fallback = "")
{
    auto found = value.find(property);
    return found != value.end() && found->is_string() ? found->get<std::string>() : fallback;
}

static std::string mutationKey(const json &message)
{
    if (stringValue(message, "action") == "edit") return stringValue(message, "element") + "." + stringValue(message, "property");
    if (stringValue(message, "action") != "command" || !message.contains("value") || !message["value"].is_object()) return {};
    const auto &value = message["value"];
    std::string command = stringValue(value, "command");
    if (!value.contains("payload") || !value["payload"].is_object()) return {};
    const auto &payload = value["payload"];
    if (command == "gameEditor.updateElement" && payload.contains("patch") && payload["patch"].is_object() && payload["patch"].size() == 1)
        return "elements." + stringValue(payload, "element") + "." + payload["patch"].begin().key();
    if (command != "gameEditor.update" || !payload.contains("patch") || !payload["patch"].is_object()) return {};
    const json *part = &payload["patch"];
    std::string key;
    while (part->is_object() && part->size() == 1) { key += "." + part->begin().key(); part = &part->begin().value(); }
    return key.empty() ? std::string() : "theme" + key;
}

static bool enqueue(json message)
{
    std::lock_guard<std::mutex> lock(actionMutex);
    const auto key = mutationKey(message);
    if (!key.empty())
    {
        // Coalesce only edits after the last action barrier. Never move a value
        // across Apply, Restore, a profile selection or an effect test.
        auto begin = actions.end();
        while (begin != actions.begin()) { auto previous = std::prev(begin); if (mutationKey(*previous).empty()) break; begin = previous; }
        for (auto item = begin; item != actions.end();)
            if (mutationKey(*item) == key) item = actions.erase(item); else ++item;
    }
    if (actions.size() >= 64) { queueFull = true; return false; }
    actions.push_back(std::move(message)); queueFull = false;
    if (wakeEvent) SetEvent(wakeEvent);
    return true;
}

static std::string newId()
{
    GUID guid{};
    if (FAILED(CoCreateGuid(&guid))) return {};
    char value[37]{};
    snprintf(value, sizeof(value), "%08lx-%04x-%04x-%02x%02x-%02x%02x%02x%02x%02x%02x",
        guid.Data1, guid.Data2, guid.Data3, guid.Data4[0], guid.Data4[1], guid.Data4[2], guid.Data4[3],
        guid.Data4[4], guid.Data4[5], guid.Data4[6], guid.Data4[7]);
    return value;
}

static void queueAction(const char *action, const char *element = nullptr, const char *property = nullptr, json value = nullptr)
{
    json message = { { "protocol", 1 }, { "id", newId() }, { "action", action } };
    if (element) message["element"] = element;
    if (property) message["property"] = property;
    if (!value.is_null()) message["value"] = value;
    if (std::string(action) == "restoreOriginal")
    {
        // Explicit restoration supersedes unconfirmed edits. The native bridge
        // restores immediately; ChartsHub also serializes a final restoration
        // after any command it already started processing.
        std::lock_guard<std::mutex> lock(actionMutex);
        for (auto item = actions.begin(); item != actions.end();)
            if (stringValue(*item, "action") == "command" || stringValue(*item, "action") == "edit") item = actions.erase(item); else ++item;
        actions.push_front(std::move(message)); restoreRequested = true; transportProblem = 0;
        if (wakeEvent) SetEvent(wakeEvent);
    }
    else enqueue(std::move(message));
}

static int pendingProblem(const json &pending, ULONGLONG sentAt, ULONGLONG ticks, long long now,
    const std::string &session, const std::string &connection = "")
{
    if (stringValue(pending, "action") != "command") return 0;
    const auto value = pending.find("value");
    if (value == pending.end() || !value->is_object()) return 1;
    if (!session.empty() && stringValue(*value, "sessionId") != session) return 2;
    if (!connection.empty() && stringValue(*value, "connectionId") != connection) return 2;
    const auto issued = value->find("issuedAt");
    if (issued == value->end() || !issued->is_number_integer()) return 1;
    const long long age = now - issued->get<long long>();
    if (age < -1000 || age > 30000) return 1;
    return ticks >= sentAt && ticks - sentAt >= 8000 ? 3 : 0;
}

struct SendClock
{
    ULONGLONG first = 0, last = 0;
    void start(ULONGLONG now) { first = last = now; }
    void retry(ULONGLONG now) { last = now; }
};

struct FileStamp { bool loaded = false; DWORD size = 0; FILETIME modified{}; };

static bool readState(const std::wstring &filename, json &value, FileStamp &stamp)
{
    WIN32_FILE_ATTRIBUTE_DATA info{};
    if (!GetFileAttributesExW(filename.c_str(), GetFileExInfoStandard, &info)
        || (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) || info.nFileSizeHigh || info.nFileSizeLow > 2 * 1024 * 1024) return false;
    if (stamp.loaded && stamp.size == info.nFileSizeLow && CompareFileTime(&stamp.modified, &info.ftLastWriteTime) == 0)
    {
        unchangedFiles++; return false;
    }
    HANDLE file = CreateFileW(filename.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    std::string bytes(info.nFileSizeLow, '\0');
    DWORD received = 0;
    bool ok = ReadFile(file, bytes.data(), (DWORD)bytes.size(), &received, nullptr) && received == bytes.size();
    CloseHandle(file);
    if (!ok) return false;
    auto parsed = json::parse(bytes, nullptr, false);
    if (!parsed.is_object() || parsed.value("protocol", 0) != 1 || parsed.value("processId", 0) != (int)GetCurrentProcessId()) return false;
    stamp.loaded = true; stamp.size = info.nFileSizeLow; stamp.modified = info.ftLastWriteTime;
    fileParses++;
    value = std::move(parsed);
    return true;
}

static void writeAction(const json &value)
{
    std::wstring temporary = actionPath + L".tmp";
    std::string bytes = value.dump();
    if (bytes.size() > 4096) return;
    HANDLE file = CreateFileW(temporary.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return;
    DWORD written = 0;
    bool ok = WriteFile(file, bytes.data(), (DWORD)bytes.size(), &written, nullptr) && written == bytes.size();
    if (ok) FlushFileBuffers(file);
    CloseHandle(file);
    if (ok) MoveFileExW(temporary.c_str(), actionPath.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
}

static void requestPanel(bool visible)
{
    localOpen = desiredOpen = visible; visibilityPending = true;
    requestedOpen = visible;
    queueAction("togglePanel");
}

static DWORD WINAPI work(void *)
{
    json pending;
    SendClock sent;
    std::string gameSession, connection, lastPaletteReset;
    FileStamp nativeStamp, editorStamp;
    while (true)
    {
        bool queued;
        { std::lock_guard<std::mutex> lock(actionMutex); queued = !actions.empty(); }
        HANDLE events[] = { stopEvent, wakeEvent };
        const DWORD wait = WaitForMultipleObjects(2, events, FALSE,
            reportedOpen || requestedOpen || !pending.is_null() || queued ? 50 : 500);
        if (wait == WAIT_OBJECT_0 || wait == WAIT_FAILED) break;
        try
        {
            json next, nextEditor;
            if (readState(editorPath, nextEditor, editorStamp))
            {
                const auto nextConnection = stringValue(nextEditor, "connectionId");
                if (!connection.empty() && nextConnection != connection)
                {
                    if (stringValue(pending, "action") == "command") pending = nullptr;
                    { std::lock_guard<std::mutex> lock(actionMutex);
                        for (auto item = actions.begin(); item != actions.end();)
                            if (stringValue(*item, "action") == "command" || stringValue(*item, "action") == "edit") item = actions.erase(item); else ++item;
                    }
                    writeAction({ { "protocol", 1 }, { "id", newId() }, { "action", "panelReady" } });
                    transportProblem = 2;
                }
                connection = nextConnection;
                if (!pending.is_null() && stringValue(pending, "action") == "command"
                    && stringValue(nextEditor, "lastActionId") == stringValue(pending, "id"))
                {
                    const auto &value = pending.at("value");
                    if (stringValue(value, "command") == "gameEditor.resetOption"
                        && stringValue(value.at("payload"), "path").find(".laneColors.") != std::string::npos)
                        lastPaletteReset = stringValue(pending, "id");
                    pending = nullptr;
                    // Drain the last acknowledged command from disk as well:
                    // reopening ChartsHub must never repeat it automatically.
                    writeAction({ { "protocol", 1 }, { "id", newId() }, { "action", "panelReady" } });
                }
                // Keep the palette acknowledgement even when another command
                // updates the host snapshot before the next frame.
                if (!lastPaletteReset.empty()) nextEditor["_panelPaletteResetId"] = lastPaletteReset;
                auto immutable = std::make_shared<const json>(std::move(nextEditor));
                std::lock_guard<std::mutex> lock(snapshotMutex); editorSnapshot = std::move(immutable);
            }
            if (readState(statePath, next, nativeStamp))
            {
                const auto session = stringValue(next, "sessionId");
                if (!gameSession.empty() && session != gameSession)
                {
                    pending = nullptr;
                    std::lock_guard<std::mutex> lock(actionMutex); actions.clear(); transportProblem = 2;
                }
                gameSession = session;
                reportedOpen = next.contains("panelVisible") && next["panelVisible"].is_boolean() && next["panelVisible"].get<bool>();
                if (!pending.is_null() && stringValue(pending, "action") != "command" && next.value("lastUiActionId", json()).is_string()
                    && next["lastUiActionId"] == pending["id"]) pending = nullptr;
                auto immutable = std::make_shared<const json>(std::move(next));
                std::lock_guard<std::mutex> lock(snapshotMutex); snapshot = std::move(immutable);
            }
            if (restoreRequested.exchange(false) && (stringValue(pending, "action") == "command" || stringValue(pending, "action") == "edit")) pending = nullptr;
            const int problem = pendingProblem(pending, sent.first, GetTickCount64(), epochMilliseconds(), gameSession, connection);
            if (problem)
            {
                transportProblem = problem;
                { std::lock_guard<std::mutex> lock(actionMutex); actions.clear(); }
                // Replace the stale command file with a harmless handshake.
                // An abandoned command must not replay when ChartsHub returns.
                pending = { { "protocol", 1 }, { "id", newId() }, { "action", "panelReady" } };
                writeAction(pending); sent.start(GetTickCount64());
            }
            json action;
            {
                std::lock_guard<std::mutex> lock(actionMutex);
                if (pending.is_null() && !actions.empty()) { action = std::move(actions.front()); actions.pop_front(); }
            }
            if (!action.is_null())
            {
                const int expired = pendingProblem(action, GetTickCount64(), GetTickCount64(), epochMilliseconds(), gameSession, connection);
                if (expired)
                {
                    transportProblem = expired;
                    std::lock_guard<std::mutex> lock(actionMutex); actions.clear();
                }
                else { pending = std::move(action); writeAction(pending); sent.start(GetTickCount64()); }
            }
            else if (!pending.is_null() && GetTickCount64() - sent.last > 2000) { writeAction(pending); sent.retry(GetTickCount64()); }
        }
        catch (...) { }
    }
    return 0;
}

static void startWorker()
{
    if (started.exchange(true)) return;
    wchar_t executable[32768]{};
    DWORD length = GetModuleFileNameW(nullptr, executable, (DWORD)std::size(executable));
    std::wstring full(executable, length);
    size_t slash = full.find_last_of(L"\\/");
    if (slash == std::wstring::npos || _wcsicmp(full.substr(slash + 1).c_str(), L"Clone Hero.exe") != 0) return;
    std::wstring directory = full.substr(0, slash) + L"\\UserData\\ChartsHubGameVisuals\\";
    statePath = directory + L"state.json";
    editorPath = directory + L"editor-state.json";
    actionPath = directory + L"ui-action.json";
    stopEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    wakeEvent = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    if (stopEvent && wakeEvent)
    {
        // Pin only after successful game/runtime detection. A render addon may
        // otherwise be unloaded while its file worker is still executing.
        HMODULE pinned{};
        if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN,
            reinterpret_cast<LPCWSTR>(&work), &pinned)) return;
        workerHandle = CreateThread(nullptr, 0, work, nullptr, 0, nullptr);
        if (workerHandle) queueAction("panelReady");
    }
}

static const json &objectValue(const json &value, const char *name)
{
    static const json empty = json::object();
    auto found = value.find(name);
    return found != value.end() && found->is_object() ? *found : empty;
}

static int integerValue(const json &value, const char *name, int fallback)
{
    auto found = value.find(name);
    return found != value.end() && found->is_number_integer() ? found->get<int>() : fallback;
}

static bool booleanValue(const json &value, const char *name, bool fallback = false)
{
    auto found = value.find(name);
    return found != value.end() && found->is_boolean() ? found->get<bool>() : fallback;
}

static bool supports(const json &editor, const std::string &path)
{
    const auto &native = objectValue(editor, "native");
    auto values = native.find("capabilities");
    if (values == native.end() || !values->is_array()) return false;
    for (const auto &value : *values)
    {
        if (!value.is_string()) continue;
        const auto capability = value.get<std::string>();
        if (capability == "*" || capability == path || (path.size() > capability.size()
            && path.compare(0, capability.size(), capability) == 0 && path[capability.size()] == '.')) return true;
        if (capability.size() >= 2 && capability.substr(capability.size() - 2) == ".*"
            && path.compare(0, capability.size() - 1, capability, 0, capability.size() - 1) == 0) return true;
    }
    return false;
}

static bool editorReady(const json &editor, const json &state)
{
    if (!editor.is_object() || !editor.contains("draft") || !editor["draft"].is_object()
        || !editor.contains("writtenAt") || !editor["writtenAt"].is_number_integer()) return false;
    const long long age = epochMilliseconds() - editor["writtenAt"].get<long long>();
    const auto session = stringValue(editor, "sessionId");
    return age >= 0 && age < 12000 && !session.empty() && !stringValue(editor, "connectionId").empty() && session == stringValue(state, "sessionId")
        && objectValue(editor, "native").value("connected", false);
}

static bool queueCommand(const json &editor, const char *command, const json &payload = json::object(),
    std::string *queuedId = nullptr)
{
    transportProblem = 0;
    const auto id = newId();
    if (id.empty() || !enqueue({ { "protocol", 1 }, { "id", id }, { "action", "command" },
        { "value", { { "command", command }, { "payload", payload }, { "applyLive", applyLive },
            { "sessionId", stringValue(editor, "sessionId") }, { "connectionId", stringValue(editor, "connectionId") }, { "issuedAt", epochMilliseconds() } } } })) return false;
    if (queuedId) *queuedId = id;
    return true;
}

static void clearDrafts()
{
    drafts.clear(); lastEdits.clear(); profileNameInitialized = false;
    pendingPaletteReset.clear();
}

static bool sameValue(const json &left, const json &right)
{
    if (left.is_number() && right.is_number()) return std::fabs(left.get<double>() - right.get<double>()) < .0001;
    return left == right;
}

static LocalValue &localValue(const std::string &key, const json &incoming)
{
    auto &local = drafts[key];
    if (local.dirty && sameValue(local.value, incoming)) { local.dirty = false; local.submitted = 0; }
    if (local.dirty && local.submitted && GetTickCount64() - local.submitted > 15000) local.dirty = false;
    if (!local.initialized || !local.dirty) { local.value = incoming; local.initialized = true; }
    return local;
}

static void submit(LocalValue &local, const std::string &key, const json &editor,
    const char *command, const json &payload, bool final)
{
    if (!local.dirty || (!final && (!applyLive || sameValue(local.value, local.sent)))) return;
    const auto now = GetTickCount64();
    if (!final && now - lastEdits[key] < 125) return;
    if (queueCommand(editor, command, payload))
    {
        lastEdits[key] = now; local.submitted = now; local.sent = local.value;
    }
}

static void editElement(const json &editor, const char *category, const char *property,
    LocalValue &local, bool final)
{
    submit(local, std::string("elements.") + category + "." + property, editor, "gameEditor.updateElement",
        { { "element", category }, { "patch", { { property, local.value } } } }, final);
}

struct PanelPalette
{
    const char *id, *label;
    ImVec4 background, surface, control, text, muted, border, accent, warning;
};

static constexpr PanelPalette panelPalettes[] = {
    { "navy", "ChartsHub", {.043f, .075f, .125f, .98f}, {.067f, .102f, .161f, 1.f}, {.09f, .16f, .235f, 1.f},
        {.93f, .96f, 1.f, 1.f}, {.63f, .72f, .81f, 1.f}, {.16f, .30f, .39f, 1.f}, {0.f, .8353f, 1.f, 1.f}, {1.f, .78f, .49f, 1.f} },
    { "graphite", "Graphite", {.095f, .10f, .12f, .98f}, {.13f, .135f, .16f, 1.f}, {.19f, .195f, .23f, 1.f},
        {.96f, .96f, .98f, 1.f}, {.72f, .73f, .78f, 1.f}, {.28f, .29f, .33f, 1.f}, {1.f, .74f, .44f, 1.f}, {1.f, .78f, .55f, 1.f} },
    { "light", "Clair", {.94f, .96f, .985f, .99f}, {1.f, 1.f, 1.f, 1.f}, {.88f, .91f, .95f, 1.f},
        {.085f, .14f, .22f, 1.f}, {.31f, .37f, .47f, 1.f}, {.66f, .73f, .80f, 1.f}, {.025f, .37f, .68f, 1.f}, {.58f, .22f, .04f, 1.f} },
};

struct PanelAppearance
{
    int preset = 0;
    std::optional<ImVec4> customAccent;
    const PanelPalette &palette() const { return panelPalettes[preset]; }
    ImVec4 accent() const { return customAccent.value_or(palette().accent); }
};

static PanelAppearance appearance;
static bool panelPreferencesLoaded = false, appearancePending = false;
static constexpr const char *appearanceSection = "CHARTSHUB_VISUALS";
static constexpr const char *appearanceKey = "PanelAppearance";
static constexpr const char *applyLiveKey = "ApplyLive";

struct PanelLanguage { const char *code, *name, *latinName; };
static constexpr PanelLanguage panelLanguages[] = {
    {"fr", "Français", "Français"},
    {"en", "English", "English"},
    {"es-MX", "Español (México)", "Español (México)"},
    {"zh-Hans", "简体中文", "Chinese (Simplified)"},
    {"ja", "日本語", "Japanese"},
};

static constexpr int followDesktop = -1;
static int selectedLanguage = followDesktop, desktopLanguage = 1, displayLanguage = 1;
static bool languageLoaded = false, missingPanelFont = false;
static constexpr const char *languageKey = "PanelLanguage", *desktopLanguageKey = "PanelDesktopLanguage";

static int panelLanguageIndex(std::string_view code)
{
    for (int index = 0; index < static_cast<int>(std::size(panelLanguages)); ++index)
        if (code == panelLanguages[index].code) return index;
    return followDesktop;
}

static int systemPanelLanguage()
{
    switch (PRIMARYLANGID(GetUserDefaultUILanguage()))
    {
    case LANG_FRENCH: return 0;
    case LANG_SPANISH: return 2;
    case LANG_CHINESE: return 3;
    case LANG_JAPANESE: return 4;
    default: return 1;
    }
}

static int loadLanguageSetting(reshade::api::effect_runtime *runtime, const char *key)
{
    char value[24]{};
    size_t length = sizeof(value) - 1;
    if (!reshade::get_config_value(runtime, appearanceSection, key, value, &length) || length >= sizeof(value)) return followDesktop;
    return panelLanguageIndex(value);
}

static void loadPanelLanguage(reshade::api::effect_runtime *runtime)
{
    if (languageLoaded) return;
    selectedLanguage = loadLanguageSetting(runtime, languageKey);
    desktopLanguage = loadLanguageSetting(runtime, desktopLanguageKey);
    if (desktopLanguage == followDesktop) desktopLanguage = systemPanelLanguage();
    languageLoaded = true;
}

static const char *tr(std::string_view source)
{
    static const auto phrases = [] {
        std::unordered_map<std::string_view, const PanelPhrase *> result;
        result.reserve(std::size(panelMessages));
        for (const auto &phrase : panelMessages) result.emplace(phrase.key, &phrase);
        return result;
    }();
    const auto found = phrases.find(source);
    return found == phrases.end() ? source.data() : found->second->text[displayLanguage];
}

static int hexNibble(char c)
{
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static PanelAppearance parseAppearance(std::string_view saved)
{
    const auto separator = saved.find(':');
    if (separator == std::string_view::npos) return {};
    const auto preset = saved.substr(0, separator), colour = saved.substr(separator + 1);
    for (int index = 0; index < static_cast<int>(std::size(panelPalettes)); ++index)
    {
        if (preset != panelPalettes[index].id) continue;
        if (colour == "default") return {index, std::nullopt};
        if (colour.size() != 7 || colour.front() != '#') return {index, std::nullopt};
        float rgb[3];
        for (int channel = 0; channel != 3; ++channel)
        {
            const int high = hexNibble(colour[1 + channel * 2]), low = hexNibble(colour[2 + channel * 2]);
            if (high < 0 || low < 0) return {index, std::nullopt};
            rgb[channel] = (high * 16 + low) / 255.f;
        }
        return {index, ImVec4(rgb[0], rgb[1], rgb[2], 1.f)};
    }
    return {};
}

static std::string serializeAppearance(const PanelAppearance &value)
{
    if (!value.customAccent) return std::string(value.palette().id) + ":default";
    const auto colour = *value.customAccent;
    auto byte = [](float v) { return static_cast<unsigned>(std::lround(std::clamp(v, 0.f, 1.f) * 255.f)); };
    char serialized[32];
    snprintf(serialized, sizeof(serialized), "%s:#%02x%02x%02x", value.palette().id, byte(colour.x), byte(colour.y), byte(colour.z));
    return serialized;
}

static void loadPanelPreferences(reshade::api::effect_runtime *runtime)
{
    if (panelPreferencesLoaded) return;
    char saved[40]{};
    size_t length = sizeof(saved) - 1;
    if (reshade::get_config_value(runtime, appearanceSection, appearanceKey, saved, &length) && length < sizeof(saved))
        appearance = parseAppearance(saved);
    reshade::get_config_value(runtime, appearanceSection, applyLiveKey, applyLive);
    panelPreferencesLoaded = true;
}

static void saveAppearance(reshade::api::effect_runtime *runtime)
{
    const auto saved = serializeAppearance(appearance);
    reshade::set_config_value(runtime, appearanceSection, appearanceKey, saved.c_str());
    appearancePending = false;
}

static void saveApplyLive(reshade::api::effect_runtime *runtime)
{
    reshade::set_config_value(runtime, appearanceSection, applyLiveKey, applyLive);
}

static constexpr ImVec4 blend(ImVec4 from, ImVec4 to, float fraction)
{
    return {from.x + (to.x - from.x) * fraction, from.y + (to.y - from.y) * fraction,
        from.z + (to.z - from.z) * fraction, from.w + (to.w - from.w) * fraction};
}

static float luminance(ImVec4 colour)
{
    auto linear = [](float value) { return value <= .04045f ? value / 12.92f : std::pow((value + .055f) / 1.055f, 2.4f); };
    return .2126f * linear(colour.x) + .7152f * linear(colour.y) + .0722f * linear(colour.z);
}

static ImVec4 contrastAccent(ImVec4 accent, ImVec4 background, ImVec4 fallback)
{
    const float a = luminance(accent), b = luminance(background);
    return (std::max(a, b) + .05f) / (std::min(a, b) + .05f) >= 4.5f ? accent : fallback;
}

class PanelTheme
{
public:
    PanelTheme(float scale, const PanelPalette &p, ImVec4 accent, ImFont *font)
    {
        ImGui::PushFont(font, std::round(16.f * scale));
        const auto focus = contrastAccent(accent, p.control, p.text);
        const auto hover = blend(p.control, focus, .12f), selected = blend(p.control, focus, .23f);
        colors({
            { ImGuiCol_Text, p.text }, { ImGuiCol_TextDisabled, p.muted },
            { ImGuiCol_WindowBg, p.background }, { ImGuiCol_PopupBg, p.surface },
            { ImGuiCol_Border, p.border },
            { ImGuiCol_BorderShadow, {0.f, 0.f, 0.f, 0.f} },
            { ImGuiCol_TitleBg, p.surface }, { ImGuiCol_TitleBgActive, hover }, { ImGuiCol_TitleBgCollapsed, p.surface },
            { ImGuiCol_FrameBg, p.control }, { ImGuiCol_FrameBgHovered, hover }, { ImGuiCol_FrameBgActive, selected },
            { ImGuiCol_Button, p.control }, { ImGuiCol_ButtonHovered, hover }, { ImGuiCol_ButtonActive, selected },
            { ImGuiCol_Header, p.control }, { ImGuiCol_HeaderHovered, hover }, { ImGuiCol_HeaderActive, selected },
            { ImGuiCol_Tab, p.surface }, { ImGuiCol_TabHovered, hover }, { ImGuiCol_TabSelected, selected },
            { ImGuiCol_TabSelectedOverline, focus }, { ImGuiCol_TabDimmed, p.surface }, { ImGuiCol_TabDimmedSelected, hover },
            { ImGuiCol_TabDimmedSelectedOverline, focus },
            { ImGuiCol_CheckMark, focus }, { ImGuiCol_SliderGrab, focus }, { ImGuiCol_SliderGrabActive, p.text },
            { ImGuiCol_ScrollbarBg, p.surface }, { ImGuiCol_ScrollbarGrab, p.border },
            { ImGuiCol_ScrollbarGrabHovered, blend(p.border, focus, .25f) },
            { ImGuiCol_ScrollbarGrabActive, blend(p.border, focus, .5f) },
            { ImGuiCol_Separator, p.border }, { ImGuiCol_ResizeGrip, p.border },
            { ImGuiCol_ResizeGripHovered, focus }, { ImGuiCol_ResizeGripActive, focus }, { ImGuiCol_NavCursor, focus },
            { ImGuiCol_TextSelectedBg, ImVec4(focus.x, focus.y, focus.z, .35f) },
        });
        var(ImGuiStyleVar_WindowPadding, ImVec2(14 * scale, 11 * scale));
        var(ImGuiStyleVar_FramePadding, ImVec2(9 * scale, 5 * scale));
        var(ImGuiStyleVar_ItemSpacing, ImVec2(9 * scale, 6 * scale));
        var(ImGuiStyleVar_ItemInnerSpacing, ImVec2(8 * scale, 5 * scale));
        var(ImGuiStyleVar_WindowRounding, 12 * scale);
        var(ImGuiStyleVar_WindowBorderSize, 1.f);
        var(ImGuiStyleVar_FrameRounding, 6 * scale);
        var(ImGuiStyleVar_FrameBorderSize, 1.f);
        var(ImGuiStyleVar_PopupRounding, 8 * scale);
        var(ImGuiStyleVar_PopupBorderSize, 1.f);
        var(ImGuiStyleVar_GrabMinSize, 12 * scale);
        var(ImGuiStyleVar_GrabRounding, 4 * scale);
        var(ImGuiStyleVar_ScrollbarSize, 12 * scale);
        var(ImGuiStyleVar_ScrollbarRounding, 6 * scale);
        var(ImGuiStyleVar_TabRounding, 6 * scale);
    }
    ~PanelTheme()
    {
        ImGui::PopStyleVar(vars);
        ImGui::PopStyleColor(colorCount);
        ImGui::PopFont();
    }
    PanelTheme(const PanelTheme &) = delete;
    PanelTheme &operator=(const PanelTheme &) = delete;

private:
    int colorCount = 0, vars = 0;
    void colors(std::initializer_list<std::pair<ImGuiCol, ImVec4>> values)
    {
        for (const auto &value : values) { ImGui::PushStyleColor(value.first, value.second); ++colorCount; }
    }
    template<class Value> void var(ImGuiStyleVar key, Value value) { ImGui::PushStyleVar(key, value); ++vars; }
};

static constexpr const char *resetLabel = "Reset court";

static void setFieldWidth(const char *label, bool hasReset = false)
{
    const float available = ImGui::GetContentRegionAvail().x;
    const auto &style = ImGui::GetStyle();
    const float labelWidth = ImGui::CalcTextSize(tr(label), nullptr, true).x + style.ItemInnerSpacing.x;
    const float resetWidth = hasReset ? ImGui::CalcTextSize(tr(resetLabel)).x + style.FramePadding.x * 2 + style.ItemSpacing.x : 0.f;
    ImGui::SetNextItemWidth(std::max(1.f, std::min(available * .63f, available - labelWidth - resetWidth)));
}

static void continueActionRow(float needed)
{
    const float used = ImGui::GetItemRectMax().x - ImGui::GetCursorScreenPos().x;
    if (used + ImGui::GetStyle().ItemSpacing.x + needed <= ImGui::GetContentRegionAvail().x)
        ImGui::SameLine();
}

static void nextActionButton(const char *label)
{
    continueActionRow(ImGui::CalcTextSize(tr(label)).x + ImGui::GetStyle().FramePadding.x * 2);
}

static bool drawResetButton(const char *id)
{
    ImGui::PushID(id);
    nextActionButton(resetLabel);
    const bool pressed = ImGui::Button(tr(resetLabel));
    if (ImGui::IsItemHovered()) ImGui::SetTooltip("%s", tr("Réinitialiser ce réglage"));
    ImGui::PopID();
    return pressed;
}

static void forgetOption(const std::string &path)
{
    drafts.erase(path);
    lastEdits.erase(path);
}

static bool queueOptionReset(const json &editor, const std::string &path, std::string *queuedId = nullptr)
{
    if (!queueCommand(editor, "gameEditor.resetOption", { { "path", path } }, queuedId))
        return false;
    forgetOption(path);
    return true;
}

static void resetOption(const json &editor, const std::string &path)
{
    if (drawResetButton(path.c_str())) queueOptionReset(editor, path);
}

static bool primaryButton(const char *label, ImVec4 accent)
{
    const bool lightAccent = luminance(accent) > .179f;
    const ImVec4 foreground = lightAccent ? ImVec4(0.f, 0.f, 0.f, 1.f) : ImVec4(1.f, 1.f, 1.f, 1.f);
    const ImVec4 hoverTarget = lightAccent ? ImVec4(1.f, 1.f, 1.f, 1.f) : ImVec4(0.f, 0.f, 0.f, 1.f);
    ImGui::PushStyleColor(ImGuiCol_Text, foreground);
    ImGui::PushStyleColor(ImGuiCol_Button, accent);
    ImGui::PushStyleColor(ImGuiCol_ButtonHovered, blend(accent, hoverTarget, .12f));
    ImGui::PushStyleColor(ImGuiCol_ButtonActive, blend(accent, hoverTarget, .22f));
    const bool pressed = ImGui::Button(tr(label));
    ImGui::PopStyleColor(4);
    return pressed;
}

static bool booleanControl(const char *label, const std::string &key, bool incoming, LocalValue *&out)
{
    auto &local = localValue(key, incoming);
    bool value = local.value.is_boolean() ? local.value.get<bool>() : incoming;
    bool changed = ImGui::Checkbox(tr(label), &value);
    if (changed) { local.value = value; local.dirty = true; }
    out = &local; return changed;
}

static bool numberControl(const char *label, const std::string &key, double incoming,
    float low, float high, LocalValue *&out, const char *format = "%.2f")
{
    auto &local = localValue(key, incoming);
    float value = local.value.is_number() ? local.value.get<float>() : (float)incoming;
    setFieldWidth(label, true);
    if (ImGui::SliderFloat(tr(label), &value, low, high, format)) { local.value = value; local.dirty = true; }
    bool final = ImGui::IsItemDeactivatedAfterEdit();
    out = &local; return final;
}

static bool decodeColor(const json &value, float (&rgb)[3])
{
    if (!value.is_string()) return false;
    const auto text = value.get<std::string>();
    if (text.size() != 7 || text[0] != '#') return false;
    unsigned int selected;
    if (sscanf_s(text.c_str() + 1, "%x", &selected) != 1) return false;
    rgb[0] = ((selected >> 16) & 255) / 255.f;
    rgb[1] = ((selected >> 8) & 255) / 255.f;
    rgb[2] = (selected & 255) / 255.f; return true;
}

static bool colorControl(const char *label, const std::string &key, const json &incoming, LocalValue *&out,
    const json *commonColor = nullptr)
{
    auto &local = localValue(key, incoming);
    float rgb[3] = { 1, 1, 1 };
    const bool hasColor = decodeColor(local.value, rgb);
    std::string commonLabel;
    const char *displayLabel = tr(label);
    if (commonColor)
    {
        commonLabel = displayLabel;
        if (!hasColor && decodeColor(*commonColor, rgb))
            commonLabel += " (" + std::string(tr("Commune")) + ")";
        commonLabel.append("###").append(label);
        displayLabel = commonLabel.c_str();
    }
    setFieldWidth(commonColor ? displayLabel : label, true);
    if (ImGui::ColorEdit3(displayLabel, rgb))
    {
        char selected[8];
        snprintf(selected, sizeof(selected), "#%02x%02x%02x", (unsigned)std::lround(std::clamp(rgb[0], 0.f, 1.f) * 255),
            (unsigned)std::lround(std::clamp(rgb[1], 0.f, 1.f) * 255), (unsigned)std::lround(std::clamp(rgb[2], 0.f, 1.f) * 255));
        local.value = selected; local.dirty = true;
    }
    bool final = ImGui::IsItemDeactivatedAfterEdit();
    out = &local; return final;
}

static void drawSectionSelector()
{
    setFieldWidth("Section");
    const char *labels[std::size(categories)];
    std::transform(std::begin(categoryLabels), std::end(categoryLabels), labels, [](const char *label) { return tr(label); });
    ImGui::Combo(tr("Section"), &selectedElement, labels, static_cast<int>(std::size(labels)));
}

struct LayoutTarget { const char *key, *label; };
static constexpr LayoutTarget hudLayoutTargets[] = {
    { "score", "Score" }, { "combo", "Combo" }, { "stars", "Étoiles" }, { "starPowerMeter", "Jauge Star Power" },
    { "songProgress", "Progression du morceau" }
};
static constexpr LayoutTarget highwayLineTargets[] = {
    { "strike", "Ligne de frappe" }, { "laneSeparators", "Séparateurs de pistes" }, { "measureMarkers", "Repères de mesure" }
};

struct LayoutField { const char *key, *label; int minimum, maximum, initial; };
static constexpr LayoutField hudLayoutFields[] = {
    { "x", "Décalage horizontal", -100, 100, 0 }, { "y", "Décalage vertical", -100, 100, 0 },
    { "scale", "Taille", 50, 200, 100 }
};
static constexpr LayoutField highwayLineFields[] = {
    { "thickness", "Épaisseur", 25, 250, 100 }, { "opacity", "Opacité", 0, 100, 100 }
};

static void updateLayoutField(const json &editor, const char *section, const char *target, const char *field,
    LocalValue &local, bool final)
{
    const auto path = std::string(section) + "." + target + "." + field;
    submit(local, path, editor, "gameEditor.update",
        { { "patch", { { section, { { target, { { field, local.value } } } } } } } }, final);
}

template<size_t TargetCount, size_t FieldCount>
static void drawLayoutOptions(const json &editor, const char *section, const char *label, int &selected,
    const LayoutTarget (&targets)[TargetCount], const LayoutField (&fields)[FieldCount], bool isHud = false)
{
    ImGui::PushID(section);
    const char *labels[TargetCount];
    std::transform(std::begin(targets), std::end(targets), labels, [](const auto &target) { return tr(target.label); });
    setFieldWidth(label);
    ImGui::Combo(tr(label), &selected, labels, static_cast<int>(TargetCount));
    const auto &target = targets[selected];
    const auto &value = objectValue(objectValue(objectValue(editor, "draft"), section), target.key);
    const auto prefix = std::string(section) + "." + target.key + ".";
    ImGui::PushID(target.key);
    if (isHud)
    {
        const auto path = prefix + "visible";
        const bool available = supports(editor, path);
        ImGui::BeginDisabled(!available);
        LocalValue *local;
        if (booleanControl("Afficher cet element", path, booleanValue(value, "visible", true), local) && available)
            updateLayoutField(editor, section, target.key, "visible", *local, true);
        resetOption(editor, path);
        ImGui::EndDisabled();
    }
    const bool available = std::any_of(std::begin(fields), std::end(fields),
        [&](const auto &field) { return supports(editor, prefix + field.key); });
    if (!available && !(isHud && supports(editor, prefix + "visible")))
        ImGui::TextWrapped("%s", tr("Disponible quand cet élément est détecté en partie."));
    for (const auto &field : fields)
    {
        const auto path = prefix + field.key;
        const bool supported = supports(editor, path);
        ImGui::BeginDisabled(!supported);
        const auto incoming = value.find(field.key);
        auto &local = localValue(path, incoming != value.end() && incoming->is_number_integer() ? *incoming : json(field.initial));
        int percent = local.value.get<int>();
        setFieldWidth(field.label, true);
        bool changed = ImGui::SliderInt(tr(field.label), &percent, field.minimum, field.maximum, "%d %%", ImGuiSliderFlags_AlwaysClamp);
        bool final = ImGui::IsItemDeactivatedAfterEdit();
        const bool reset = drawResetButton(path.c_str());
        if (std::string_view(field.key) == "x")
        {
            const bool left = ImGui::SmallButton(tr("Bord gauche"));
            nextActionButton("Bord droit");
            const bool right = ImGui::SmallButton(tr("Bord droit"));
            if (left || right)
            {
                percent = left ? field.minimum : field.maximum;
                changed = final = true;
            }
        }
        if (changed) { local.value = percent; local.dirty = true; }
        if (supported)
        {
            if (reset) queueOptionReset(editor, path);
            else updateLayoutField(editor, section, target.key, field.key, local, final);
        }
        ImGui::EndDisabled();
    }
    if (isHud)
    {
        const auto drawColor = [&](const char *field, const char *fieldLabel, const json *commonColor = nullptr)
        {
            const auto path = prefix + field;
            const bool supported = supports(editor, path);
            ImGui::BeginDisabled(!supported);
            LocalValue *local;
            const bool final = colorControl(fieldLabel, path, value.value(field, json(nullptr)), local, commonColor);
            if (supported) updateLayoutField(editor, section, target.key, field, *local, final);
            resetOption(editor, path);
            ImGui::EndDisabled();
        };
        const std::string_view targetKey = target.key;
        drawColor("color", targetKey == "songProgress" ? "Couleur du remplissage" : "Couleur de l’élément");
        if (targetKey == "stars")
        {
            const auto commonColor = value.value("color", json(nullptr));
            drawColor("progressColor", "Couleur de la progression des étoiles", &commonColor);
            drawColor("numberColor", "Couleur du chiffre dans l’étoile", &commonColor);
        }
        if (targetKey == "songProgress")
        {
            drawColor("trackColor", "Couleur du fond de la barre");
            drawColor("markerColor", "Couleur du repère");
        }
    }
    ImGui::PopID();
    ImGui::PopID();
    ImGui::Spacing();
    ImGui::Separator();
    ImGui::Spacing();
}

static void drawElement(const json &editor)
{
    const char *category = categories[selectedElement];
    static int selectedHudTarget = 0, selectedHighwayLine = 0;
    if (std::string_view(category) == "hud")
        drawLayoutOptions(editor, "hudLayout", "Élément du HUD", selectedHudTarget, hudLayoutTargets, hudLayoutFields, true);
    if (std::string_view(category) == "highway")
        drawLayoutOptions(editor, "highwayLines", "Lignes du highway", selectedHighwayLine, highwayLineTargets, highwayLineFields);
    if (std::string(category) == "section") ImGui::TextWrapped("%s", tr("En-tetes de la liste des chansons. Couleurs independantes des autres textes, menus et du logo."));
    if (std::string(category) == "logo") ImGui::TextWrapped("%s", tr("Image Clone Hero du menu principal, independante des textes et des en-tetes."));
    const auto &element = objectValue(objectValue(editor, "draft"), "elements");
    const auto &value = objectValue(element, category);
    const std::string prefix = std::string("elements.") + category + ".";
    LocalValue *local;
    if (supports(editor, prefix + "visible"))
    {
        if (booleanControl("Afficher cet element", prefix + "visible", value.value("visible", true), local))
            editElement(editor, category, "visible", *local, true);
        resetOption(editor, prefix + "visible");
    }
    if (supports(editor, prefix + "colorMode"))
    {
        auto &mode = localValue(prefix + "colorMode", value.value("colorMode", "original"));
        int choice = mode.value == "custom" ? 1 : 0;
        const char *choices[] = { tr("Couleurs originales"), tr("Couleurs personnalisees") };
        setFieldWidth("Couleurs", true);
        if (ImGui::Combo(tr("Couleurs"), &choice, choices, 2))
        {
            mode.value = choice == 1 ? "custom" : "original"; mode.dirty = true;
            editElement(editor, category, "colorMode", mode, true);
        }
        resetOption(editor, prefix + "colorMode");
    }
    bool hasColors = false;
    for (const auto &field : { std::pair<const char *, const char *>("color", "Couleur de base"), { "secondaryColor", "Couleur du contour" }, { "backgroundColor", "Couleur du fond" } })
    {
        if (!supports(editor, prefix + field.first)) continue;
        hasColors = true;
        bool final = colorControl(field.second, prefix + field.first, value.value(field.first, "#ffffff"), local);
        editElement(editor, category, field.first, *local, final);
        resetOption(editor, prefix + field.first);
    }
    if (hasColors) ImGui::TextWrapped("%s", tr("Couleur de base : conserve les balises de couleur d'origine dans les textes."));
    if (supports(editor, prefix + "laneColors"))
    {
        const auto paletteKey = prefix + "laneColors";
        if (!pendingPaletteReset.empty() && (stringValue(editor, "_panelPaletteResetId") == pendingPaletteReset
            || transportProblem.load() != 0 || GetTickCount64() - paletteResetAt >= 30000))
            pendingPaletteReset.clear();
        const bool waitingForReset = !pendingPaletteReset.empty();
        auto &palette = localValue(paletteKey, value.value("laneColors", json::array()));
        if (palette.value.is_array() && palette.value.size() == 6)
        {
            bool paletteFinal = false;
            int laneToReset = -1;
            const char *labels[] = { "Piste verte", "Piste rouge", "Piste jaune", "Piste bleue", "Piste orange", "Note ouverte" };
            ImGui::BeginDisabled(waitingForReset);
            for (int index = 0; index < 6; index++)
            {
                const auto key = paletteKey + "." + std::to_string(index);
                bool final = colorControl(labels[index], key, palette.value[index], local);
                if (!waitingForReset && local->dirty)
                {
                    palette.value[index] = local->value; palette.dirty = true;
                }
                paletteFinal = paletteFinal || final;
                if (drawResetButton(key.c_str())) laneToReset = index;
            }
            ImGui::EndDisabled();
            if (!waitingForReset)
            {
                // The existing palette edit submits the whole array. Finish any
                // earlier color edit before the reset and wait for the host's
                // refreshed palette before editing a different lane.
                editElement(editor, category, "laneColors", palette, paletteFinal);
                if (laneToReset >= 0 && queueOptionReset(editor, paletteKey + "." + std::to_string(laneToReset), &pendingPaletteReset))
                {
                    paletteResetAt = GetTickCount64();
                    forgetOption(paletteKey);
                }
            }
        }
    }
    else if (std::string(category) == "note" || std::string(category) == "fret" || std::string(category) == "drum")
        ImGui::TextWrapped("%s", tr("Les couleurs gerees par les animations du jeu restent protegees. Seule une palette stable reconnue par le module devient modifiable."));
    struct Number { const char *property, *label; float low, high, fallback; };
    const Number numbers[] = {
        { "opacity", "Opacite globale", 0, 1, 1 }, { "contentOpacity", "Opacite du contenu", 0, 1, 1 }, { "backgroundOpacity", "Opacite du fond", 0, 1, 0 },
        { "scale", "Echelle", .25f, 3, 1 }, { "rotation", "Rotation", -180, 180, 0 },
        { "x", "Position X", 0, 1, 0 }, { "y", "Position Y", 0, 1, 0 }, { "width", "Largeur", .01f, 1, .1f }, { "height", "Hauteur", .01f, 1, .1f },
        { "fontSize", "Taille du texte", 8, 120, 28 }, { "glow", "Lueur", 0, 2, 0 }, { "roundness", "Arrondi", 0, 1, .4f }, { "depth", "Relief", 0, 1, .5f }
    };
    for (const auto &field : numbers)
    {
        if (!supports(editor, prefix + field.property)) continue;
        bool final = numberControl(field.label, prefix + field.property, value.value(field.property, (double)field.fallback), field.low, field.high, local);
        // fontSize is integer in the native contract.
        if (std::string(field.property) == "fontSize" && local->value.is_number()) local->value = (int)std::lround(local->value.get<double>());
        editElement(editor, category, field.property, *local, final);
        resetOption(editor, prefix + field.property);
    }
    for (const auto &field : { std::pair<const char *, const char *>("assetId", "Texture importee"), { "fontAssetId", "Police importee" } })
    {
        if (!supports(editor, prefix + field.first)) continue;
        const auto found = value.find(field.first);
        const json incoming = found == value.end() ? json(nullptr) : *found;
        auto &selected = localValue(prefix + field.first, incoming);
        std::string name = tr("Originale");
        const auto assets = editor.find("assets");
        if (assets != editor.end() && assets->is_array())
            for (const auto &asset : *assets) if (asset.is_object() && selected.value == stringValue(asset, "id")) name = stringValue(asset, "name");
        setFieldWidth(field.second, true);
        if (ImGui::BeginCombo(tr(field.second), name.c_str()))
        {
            if (ImGui::Selectable(tr("Originale"), selected.value.is_null()))
            {
                selected.value = nullptr; selected.dirty = true;
                editElement(editor, category, field.first, selected, true);
            }
            if (assets != editor.end() && assets->is_array())
                for (const auto &asset : *assets)
                {
                    if (!asset.is_object() || stringValue(asset, "kind") != (std::string(field.first) == "fontAssetId" ? "font" : "image")) continue;
                    const auto id = stringValue(asset, "id"), title = stringValue(asset, "name");
                    ImGui::PushID(id.c_str());
                    if (ImGui::Selectable(title.c_str(), selected.value == id))
                    {
                        selected.value = id; selected.dirty = true;
                        editElement(editor, category, field.first, selected, true);
                    }
                    ImGui::PopID();
                }
            ImGui::EndCombo();
        }
        resetOption(editor, prefix + field.first);
    }
    if (ImGui::Button(tr("Reinitialiser cet element")))
    {
        queueCommand(editor, "gameEditor.resetElement", { { "element", category } }); clearDrafts();
    }
}

static void updateGlobal(const json &editor, const char *section, const char *property, LocalValue &local, bool final)
{
    submit(local, std::string(section) + "." + property, editor, "gameEditor.update",
        { { "patch", { { section, { { property, local.value } } } } } }, final);
}

static void updateThemeOption(const json &editor, const char *key, LocalValue &local, bool final)
{
    submit(local, key, editor, "gameEditor.update", { { "patch", { { key, local.value } } } }, final);
}

static void drawFlameColors(const json &editor, const json &draft)
{
    if (!ImGui::CollapsingHeader(tr("Flammes de frappe"), ImGuiTreeNodeFlags_DefaultOpen)) return;

    ImGui::PushID("flameColors");
    const auto &colors = objectValue(draft, "flameColors");
    const bool hasMode = supports(editor, "flameColors.mode");
    if (!hasMode) ImGui::TextWrapped("%s", tr("Lance une partie à la guitare 5 frettes pour accéder aux flammes."));
    ImGui::BeginDisabled(!hasMode);
    auto &mode = localValue("flameColors.mode", colors.value("mode", "original"));
    int choice = mode.value == "custom" ? 1 : 0;
    const char *options[] = { tr("Couleurs du jeu"), tr("Palette personnalisée") };
    setFieldWidth("Couleurs des flammes", true);
    if (ImGui::Combo(tr("Couleurs des flammes"), &choice, options, 2))
    {
        mode.value = choice == 1 ? "custom" : "original";
        mode.dirty = true;
        updateGlobal(editor, "flameColors", "mode", mode, true);
    }
    resetOption(editor, "flameColors.mode");
    ImGui::EndDisabled();

    const std::pair<const char *, const char *> lanes[] = {
        { "green", "Verte" }, { "red", "Rouge" }, { "yellow", "Jaune" },
        { "blue", "Bleue" }, { "orange", "Orange" }
    };
    for (const auto &[lane, label] : lanes)
    {
        ImGui::PushID(lane);
        const auto key = std::string("flameColors.") + lane;
        const bool available = supports(editor, key);
        ImGui::BeginDisabled(!available);
        LocalValue *local;
        bool final = colorControl(label, key, colors.value(lane, json(nullptr)), local);
        if (available) updateGlobal(editor, "flameColors", lane, *local, final);
        resetOption(editor, key);
        ImGui::EndDisabled();
        ImGui::PopID();
    }
    ImGui::PopID();
}

static constexpr std::pair<const char *, const char *> starPowerColors[] = {
    { "lightningColor", "Couleur des éclairs" },
    { "starPowerColor", "Couleur de la lueur Star Power" },
    { "starPowerMeterColor", "Couleur de la jauge Star Power" },
    { "starPowerNoteColor", "Contour des notes Star Power" },
    { "starPowerSustainColor", "Couleur des traînées Star Power" }
};

static constexpr std::pair<const char *, const char *> activeStarPowerColors[] = {
    { "all", "Couleur commune" },
    { "flame", "Flammes de frappe" },
    { "spark", "Étincelles" },
    { "sustain", "Trainees" },
    { "lightning", "Éclairs" },
    { "glow", "Lueur Star Power" },
    { "meter", "Jauge Star Power" },
    { "note", "Notes" },
    { "fret", "Frettes" },
    { "highway", "Highway" },
    { "hud", "Interface de jeu" }
};

static void drawActiveStarPowerColors(const json &editor, const json &draft)
{
    if (!ImGui::CollapsingHeader(tr("Couleurs en Star Power actif"))) return;
    ImGui::TextWrapped("%s", tr("Les éléments sans couleur propre reprennent la couleur commune."));
    const auto &colors = objectValue(draft, "starPowerActiveColors");
    json commonColor = nullptr;
    for (const auto &[key, label] : activeStarPowerColors)
    {
        const bool common = std::string_view(key) == "all";
        const auto path = std::string("starPowerActiveColors.") + key;
        const bool available = supports(editor, path);
        ImGui::BeginDisabled(!available);
        LocalValue *local;
        const bool final = colorControl(label, path, colors.value(key, json(nullptr)), local, common ? nullptr : &commonColor);
        if (available) updateGlobal(editor, "starPowerActiveColors", key, *local, final);
        if (common) commonColor = local->value;
        resetOption(editor, path);
        ImGui::EndDisabled();
    }
}

static void drawEffects(const json &editor)
{
    const auto &draft = objectValue(editor, "draft");
    LocalValue *local;
    for (const auto &[key, label] : starPowerColors)
    {
        const bool final = colorControl(label, key, draft.value(key, json(nullptr)), local);
        updateThemeOption(editor, key, *local, final);
        resetOption(editor, key);
    }
    drawActiveStarPowerColors(editor, draft);
    drawFlameColors(editor, draft);
}

static void drawProfiles(const json &editor)
{
    const auto &draft = objectValue(editor, "draft");
    if (!profileNameInitialized)
    {
        snprintf(profileName, sizeof(profileName), "%s", stringValue(draft, "name", tr("Mon profil")).c_str());
        profileNameInitialized = true;
    }
    setFieldWidth("Nom du profil");
    ImGui::InputText(tr("Nom du profil"), profileName, sizeof(profileName));
    const auto selected = stringValue(editor, "selectedProfileId");
    ImGui::BeginDisabled(profileName[0] == '\0');
    if (ImGui::Button(tr("Enregistrer le profil")))
    {
        json payload = { { "name", profileName } }; if (!selected.empty()) payload["id"] = selected;
        queueCommand(editor, "gameEditor.saveProfile", payload);
    }
    ImGui::EndDisabled();
    ImGui::TextWrapped("%s", tr("Les profils sont partages avec ChartsHub. Importez vos images, polices et sons dans l'application."));
}

static void drawProfileSelector(const json &editor, const std::string &profile)
{
    const auto options = editor.find("profiles");
    if (options == editor.end() || !options->is_array()) return;
    const auto &draft = objectValue(editor, "draft");
    auto title = stringValue(draft, "name", tr("Choisir un profil"));
    for (const auto &option : *options)
        if (option.is_object() && stringValue(option, "id") == profile) title = stringValue(option, "name");

    ImGui::BeginGroup();
    ImGui::TextDisabled("%s", tr("Profil"));
    ImGui::SetNextItemWidth(std::max(1.f, ImGui::GetContentRegionAvail().x));
    if (ImGui::BeginCombo("##profile", title.c_str()))
    {
        for (const auto &option : *options)
        {
            if (!option.is_object()) continue;
            const auto id = stringValue(option, "id"), name = stringValue(option, "name");
            ImGui::PushID(id.c_str());
            const bool selected = ImGui::Selectable(name.c_str(), id == profile);
            ImGui::PopID();
            if (!selected) continue;
            queueCommand(editor, "gameEditor.selectProfile", { { "id", id } });
            clearDrafts();
        }
        ImGui::EndCombo();
    }
    ImGui::EndGroup();
}

static void drawAppearance(reshade::api::effect_runtime *runtime)
{
    const char *languageLabel = tr("Langue");
    const bool cjkName = displayLanguage >= 3;
    const auto localeName = [cjkName](int index) {
        return cjkName ? panelLanguages[index].name : panelLanguages[index].latinName;
    };
    const char *languageName = selectedLanguage == followDesktop ? tr("Suivre ChartsHub") : localeName(selectedLanguage);
    setFieldWidth(languageLabel, true);
    if (ImGui::BeginCombo(languageLabel, languageName))
    {
        const auto chooseLanguage = [&](int index, const char *name) {
            if (!ImGui::Selectable(name, selectedLanguage == index) || selectedLanguage == index) return;
            selectedLanguage = index;
            reshade::set_config_value(runtime, appearanceSection, languageKey,
                index == followDesktop ? "auto" : panelLanguages[index].code);
        };
        chooseLanguage(followDesktop, tr("Suivre ChartsHub"));
        for (int index = 0; index < static_cast<int>(std::size(panelLanguages)); ++index)
            chooseLanguage(index, localeName(index));
        ImGui::EndCombo();
    }
    ImGui::BeginDisabled(selectedLanguage == followDesktop);
    if (drawResetButton("panelLanguage"))
    {
        selectedLanguage = followDesktop;
        reshade::set_config_value(runtime, appearanceSection, languageKey, "auto");
    }
    ImGui::EndDisabled();
    if (missingPanelFont)
        ImGui::TextWrapped("%s", tr("Redémarre Clone Hero pour charger la police de cette langue."));

    const char *label = "Thème du panneau";
    setFieldWidth(label, true);
    if (ImGui::BeginCombo(tr(label), tr(appearance.palette().label)))
    {
        for (int index = 0; index < static_cast<int>(std::size(panelPalettes)); ++index)
        {
            if (!ImGui::Selectable(tr(panelPalettes[index].label), index == appearance.preset) || index == appearance.preset) continue;
            appearance.preset = index;
            saveAppearance(runtime);
        }
        ImGui::EndCombo();
    }
    ImGui::BeginDisabled(appearance.preset == 0);
    if (drawResetButton("panelTheme"))
    {
        appearance.preset = 0;
        saveAppearance(runtime);
    }
    ImGui::EndDisabled();
    const auto accent = appearance.accent();
    float rgb[3] = {accent.x, accent.y, accent.z};
    label = "Couleur d’accent";
    setFieldWidth(label, true);
    if (ImGui::ColorEdit3(tr(label), rgb))
    {
        appearance.customAccent = ImVec4(std::clamp(rgb[0], 0.f, 1.f), std::clamp(rgb[1], 0.f, 1.f), std::clamp(rgb[2], 0.f, 1.f), 1.f);
        appearancePending = true;
    }
    if (appearancePending && ImGui::IsItemDeactivatedAfterEdit()) saveAppearance(runtime);
    ImGui::BeginDisabled(!appearance.customAccent);
    if (drawResetButton("panelAccent"))
    {
        appearance.customAccent.reset();
        saveAppearance(runtime);
    }
    ImGui::EndDisabled();
    ImGui::TextWrapped("%s", tr("Ces réglages s’appliquent au panneau F10 et sont conservés à la prochaine ouverture."));
}

static void panelNotice(const char *message, ImVec4 warning)
{
    ImGui::PushStyleColor(ImGuiCol_Text, warning);
    ImGui::TextWrapped("%s", tr(message));
    ImGui::PopStyleColor();
}

static void drawEditorStatus(const json &state, const json &editor)
{
    const auto &palette = appearance.palette();
    const auto accent = appearance.accent();
    const auto &draft = objectValue(editor, "draft");
    const bool active = booleanValue(state, "visualActive");
    ImGui::PushFont(ImGui::GetFont(), std::round(ImGui::GetStyle().FontSizeBase * 1.25f));
    ImGui::TextWrapped("%s", stringValue(draft, "name", stringValue(state, "themeName", tr("Original"))).c_str());
    ImGui::PopFont();
    ImGui::TextColored(active ? contrastAccent(accent, palette.background, palette.text) : palette.muted,
        "%s", tr(active ? "Thème actif dans Clone Hero" : "Apparence d’origine"));
    if (state.contains("metrics") && state["metrics"].is_object())
    {
        const auto &metrics = state["metrics"];
        char summary[160];
        snprintf(summary, sizeof(summary), tr("%.0f FPS  /  %.2f ms/image  /  module %.3f ms"),
            metrics.value("fps", 0.0), metrics.value("frameMs", 0.0), metrics.value("cpuMs", 0.0));
        continueActionRow(ImGui::CalcTextSize(summary).x);
        ImGui::TextDisabled("%s", summary);
    }
}

static void drawEditorNotices(const json &editor, bool ready)
{
    const auto &palette = appearance.palette();
    if (!ready) panelNotice("Ouvre ChartsHub pour modifier le profil. La restauration reste disponible.", palette.warning);
    const auto error = stringValue(editor, "actionError");
    if (!error.empty()) panelNotice((std::string(tr("Action interrompue. ")) + error).c_str(), palette.warning);
    if (queueFull) panelNotice("Des modifications sont déjà en attente. Attends la confirmation avant de recommencer.", palette.warning);
    switch (transportProblem.load())
    {
    case 1: panelNotice("La modification a expiré. Réessaie avec ChartsHub ouvert.", palette.warning); break;
    case 2: panelNotice("La connexion a changé. Les modifications en attente ont été annulées.", palette.warning); break;
    case 3: panelNotice("ChartsHub n’a pas répondu après 8 secondes. Vérifie son état et réessaie.", palette.warning); break;
    }
}

static void drawEditorActions(reshade::api::effect_runtime *runtime, const json &editor, bool ready)
{
    ImGui::BeginDisabled(!ready);
    const bool priorApplyLive = applyLive;
    ImGui::Checkbox(tr("Appliquer en direct"), &applyLive);
    if (ImGui::IsItemHovered()) ImGui::SetTooltip("%s", tr("Les changements s’appliquent dans le jeu pendant le réglage."));
    ImGui::BeginDisabled(applyLive);
    if (drawResetButton("applyLive")) applyLive = true;
    ImGui::EndDisabled();
    if (applyLive != priorApplyLive) saveApplyLive(runtime);
    nextActionButton("Appliquer");
    if (primaryButton("Appliquer", appearance.accent())) queueCommand(editor, "gameEditor.apply");
    nextActionButton("Annuler");
    if (ImGui::Button(tr("Annuler"))) { queueCommand(editor, "gameEditor.undo"); clearDrafts(); }
    nextActionButton("Rétablir");
    if (ImGui::Button(tr("Rétablir"))) { queueCommand(editor, "gameEditor.redo"); clearDrafts(); }
    ImGui::EndDisabled();
    nextActionButton("Restaurer l’origine");
    if (ImGui::Button(tr("Restaurer l’origine"))) { queueAction("restoreOriginal"); clearDrafts(); }
}

enum class EditorTab { Elements, Effects, Profiles, Appearance };

static void drawContents(reshade::api::effect_runtime *runtime, const json &state, const json &editor)
{
    const bool ready = editorReady(editor, state);
    const auto profile = stringValue(editor, "selectedProfileId"), session = stringValue(editor, "sessionId"), connection = stringValue(editor, "connectionId");
    if (profile != draftProfile || session != draftSession || connection != draftConnection)
    {
        clearDrafts(); draftProfile = profile; draftSession = session; draftConnection = connection;
    }

    if (!ImGui::BeginTabBar("Editeur")) return;
    auto drawTab = [&](const char *label, const char *id, EditorTab tab) {
        const auto localized = std::string(tr(label)) + "###" + id;
        if (!ImGui::BeginTabItem(localized.c_str())) return;
        if (tab == EditorTab::Elements)
        {
            ImGui::BeginDisabled(!ready);
            drawSectionSelector();
            ImGui::EndDisabled();
        }
        drawEditorActions(runtime, editor, ready);
        ImGui::Separator();

        // Keep the primary controls visible above the scrolling settings.
        // Each section keeps its own scroll position in the settings area.
        if (tab == EditorTab::Elements) ImGui::PushID(categories[selectedElement]);
        if (ImGui::BeginChild("##settings", ImVec2(0, 0), ImGuiChildFlags_None, ImGuiWindowFlags_None))
        {
            if (tab == EditorTab::Appearance)
                drawAppearance(runtime);
            else
            {
                drawEditorNotices(editor, ready);
                ImGui::BeginDisabled(!ready);
                switch (tab)
                {
                case EditorTab::Elements: drawElement(editor); break;
                case EditorTab::Effects: drawEffects(editor); break;
                case EditorTab::Profiles:
                    drawProfileSelector(editor, profile);
                    drawProfiles(editor);
                    break;
                case EditorTab::Appearance: break;
                }
                ImGui::EndDisabled();
                ImGui::Separator();
                drawEditorStatus(state, editor);
            }
        }
        ImGui::EndChild();
        if (tab == EditorTab::Elements) ImGui::PopID();
        ImGui::EndTabItem();
    };
    drawTab("Éléments", "elements", EditorTab::Elements);
    drawTab("Effets", "effects", EditorTab::Effects);
    drawTab("Profils", "profiles", EditorTab::Profiles);
    drawTab("Apparence", "appearance", EditorTab::Appearance);
    ImGui::EndTabBar();
}

static void draw(reshade::api::effect_runtime *runtime)
{
    startWorker();
    if (!reportedOpen && !localOpen && !visibilityPending)
    {
        if (appearancePending) saveAppearance(runtime);
        if (cursorChanged) { ImGui::GetIO().MouseDrawCursor = previousCursor; cursorChanged = false; }
        return;
    }
    // The closed panel performs no lock, JSON copy, allocation or ImGui work.
    // While open, the render thread takes only immutable shared pointers.
    std::shared_ptr<const json> nativeState, editorState;
    { std::unique_lock<std::mutex> lock(snapshotMutex, std::try_to_lock); if (lock.owns_lock()) { nativeState = snapshot; editorState = editorSnapshot; } }
    if (!nativeState) return;
    renderSnapshots++;
    const json &state = *nativeState;
    static const json empty = json::object();
    const json &editor = editorState ? *editorState : empty;
    if (!state.is_object()) return;
    if (state.contains("panelVisible"))
    {
        bool reported = state["panelVisible"].get<bool>();
        if (visibilityPending && reported == desiredOpen) visibilityPending = false;
        if (!visibilityPending) { localOpen = reported; requestedOpen = reported; }
        haveState = true;
    }
    if (!haveState || !localOpen)
    {
        if (appearancePending) saveAppearance(runtime);
        if (cursorChanged) { ImGui::GetIO().MouseDrawCursor = previousCursor; cursorChanged = false; }
        return;
    }
    if (!cursorChanged) { previousCursor = ImGui::GetIO().MouseDrawCursor; cursorChanged = true; }
    ImGui::GetIO().MouseDrawCursor = true;
    loadPanelPreferences(runtime);
    loadPanelLanguage(runtime);
    if (editorReady(editor, state))
    {
        const int language = panelLanguageIndex(stringValue(editor, "language"));
        if (language != followDesktop && language != desktopLanguage)
        {
            desktopLanguage = language;
            reshade::set_config_value(runtime, appearanceSection, desktopLanguageKey, panelLanguages[language].code);
        }
    }
    const int requestedLanguage = selectedLanguage == followDesktop ? desktopLanguage : selectedLanguage;
    ImFont *font = requestedLanguage >= 3 ? findPanelCjkFont(panelLanguages[requestedLanguage].code) : nullptr;
    missingPanelFont = requestedLanguage >= 3 && !font;
    displayLanguage = missingPanelFont ? 1 : requestedLanguage;
    const ImVec2 display = ImGui::GetIO().DisplaySize;
    const float scale = std::clamp(display.y / 1080.f, .9f, 1.45f);
    const ImVec2 maxSize(std::clamp(display.x - 24 * scale, 1.f, 1280 * scale),
        std::clamp(display.y - 24 * scale, 1.f, 1060 * scale));
    const ImVec2 minSize(std::min(520 * scale, maxSize.x), std::min(345 * scale, maxSize.y));
    bool visible = true;
    const PanelTheme theme(scale, appearance.palette(), appearance.accent(), font);
    ImGui::SetNextWindowSize(ImVec2(700 * scale, 620 * scale), ImGuiCond_FirstUseEver);
    ImGui::SetNextWindowSizeConstraints(minSize, maxSize);
    const auto windowFlags = ImGuiWindowFlags_NoCollapse | ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse;
    const auto windowTitle = std::string(tr("ChartsHub - Tableau de bord")) + "###ChartsHubF10";
    if (ImGui::Begin(windowTitle.c_str(), &visible, windowFlags))
    {
        drawContents(runtime, state, editor);
        if (ImGui::IsWindowHovered(ImGuiHoveredFlags_RootAndChildWindows) || ImGui::IsWindowFocused(ImGuiFocusedFlags_RootAndChildWindows)) runtime->block_input_next_frame();
    }
    ImGui::End();
    if (appearancePending && (!visible || !ImGui::IsAnyItemActive())) saveAppearance(runtime);
    if (!visible) requestPanel(false);
}

static void onPresent(reshade::api::effect_runtime *runtime)
{
    startWorker();
    if (runtime->is_key_pressed(VK_F10)) requestPanel(!localOpen);
}

BOOL APIENTRY DllMain(HMODULE instance, DWORD reason, LPVOID)
{
    if (reason == DLL_PROCESS_ATTACH)
    {
        if (!reshade::register_addon(instance)) return FALSE;
        reshade::register_event<reshade::addon_event::reshade_overlay>(draw);
        reshade::register_event<reshade::addon_event::reshade_present>(onPresent);
    }
    else if (reason == DLL_PROCESS_DETACH)
    {
        reshade::unregister_event<reshade::addon_event::reshade_overlay>(draw);
        reshade::unregister_event<reshade::addon_event::reshade_present>(onPresent);
        if (stopEvent) SetEvent(stopEvent);
        // The worker uses module code until termination. Process exit owns
        // final cleanup; the addon is not hot-unloaded while the game runs.
        reshade::unregister_addon(instance);
    }
    return TRUE;
}
