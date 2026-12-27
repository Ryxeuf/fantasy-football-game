export function pitchPaint(
  skin: string | undefined,
  row: number,
  end: boolean,
) {
  switch (skin) {
    case "goat":
      return end
        ? "bg-red-900 border-amber-300"
        : row % 2
          ? "bg-[#17493f]"
          : "bg-[#205549]";
    case "snow":
      return end ? "bg-blue-800" : row % 2 ? "bg-sky-200" : "bg-slate-100";
    case "ruins":
      return end ? "bg-stone-800" : row % 2 ? "bg-stone-600" : "bg-stone-500";
    default:
      return end
        ? "bg-slate-700"
        : row % 2
          ? "bg-emerald-900"
          : "bg-emerald-800";
  }
}
