using Mono.Cecil;
using Mono.Cecil.Cil;

if (args.Length != 2) throw new ArgumentException("MetadataAudit <game root> <module DLL>");
using var resolver = new DefaultAssemblyResolver();
resolver.AddSearchDirectory(Path.Combine(args[0], "MelonLoader", "Il2CppAssemblies"));
resolver.AddSearchDirectory(Path.Combine(args[0], "MelonLoader", "net6"));
using var module = AssemblyDefinition.ReadAssembly(args[1], new ReaderParameters { AssemblyResolver = resolver });
int checkedSites = 0;
var failures = new HashSet<string>(StringComparer.Ordinal);
var auditedWrappers = new HashSet<string>(StringComparer.Ordinal);
void Audit(MethodReference reference, string caller, int depth = 0)
{
    string owner = reference.DeclaringType.FullName;
    if (!owner.StartsWith("UnityEngine.", StringComparison.Ordinal) && !owner.StartsWith("Il2Cpp.", StringComparison.Ordinal)
        && !owner.StartsWith("Il2CppTMPro.", StringComparison.Ordinal)) return;
    if (!auditedWrappers.Add(reference.FullName)) return;
    if (depth > 32) throw new InvalidDataException("Wrapper audit recursion limit: " + reference.FullName);
    MethodDefinition target;
    try { target = reference.Resolve() ?? throw new InvalidDataException("Unresolved game API: " + reference.FullName); }
    catch (AssemblyResolutionException problem) { throw new InvalidDataException("Unavailable game reference for " + reference.FullName, problem); }
    checkedSites++;
    if (!target.HasBody) return;
    if (target.Body.Instructions.Any(item => item.OpCode.Code == Code.Ldstr
        && item.Operand is string value && value.Contains("unstripping failed", StringComparison.OrdinalIgnoreCase)))
        failures.Add(caller + " -> " + reference.FullName);
    foreach (var instruction in target.Body.Instructions)
        if (instruction.Operand is MethodReference nested && instruction.OpCode.Code is Code.Call or Code.Callvirt or Code.Newobj)
            Audit(nested, reference.FullName, depth + 1);
}
IEnumerable<TypeDefinition> Types(IEnumerable<TypeDefinition> items)
{
    foreach (var item in items) { yield return item; foreach (var nested in Types(item.NestedTypes)) yield return nested; }
}
foreach (var type in Types(module.MainModule.Types))
foreach (var method in type.Methods.Where(method => method.HasBody))
foreach (var instruction in method.Body.Instructions)
{
    if (instruction.Operand is not MethodReference reference || instruction.OpCode.Code is not (Code.Call or Code.Callvirt or Code.Newobj)) continue;
    Audit(reference, method.FullName);
}
if (checkedSites < 20) throw new InvalidDataException("Insufficient API coverage: " + checkedSites);
if (failures.Count > 0) throw new InvalidDataException("Stripped generated wrappers:\n" + string.Join("\n", failures));
Console.WriteLine($"PASS {checkedSites} actual game API call sites; no stripped generated wrappers");
