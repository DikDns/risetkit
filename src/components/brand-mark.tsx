import Image from "next/image";
import smallDark from "./brand/brand-16-dark.svg";
import smallLight from "./brand/brand-16-light.svg";
import dark from "./brand/brand-22-dark.svg";
import light from "./brand/brand-22-light.svg";

export function Brand({ compact = false }: { compact?: boolean }) {
  const size = compact ? 16 : 22;

  return (
    <span className="inline-flex items-center gap-2.5">
      <Image alt="" className="brand-dark" src={compact ? smallDark : dark} width={size} height={size} unoptimized />
      <Image alt="" className="brand-light" src={compact ? smallLight : light} width={size} height={size} unoptimized />
      {!compact && <span className="text-[20px]/none font-bold tracking-[-0.04em]">risetkit</span>}
    </span>
  );
}
