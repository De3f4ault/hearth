import Image from "next/image";

interface HearthMarkProps {
  className?: string;
  size: number;
}

export function HearthMark({ className, size }: HearthMarkProps) {
  return (
    <Image
      src="/icons/icon.svg"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={className}
    />
  );
}
