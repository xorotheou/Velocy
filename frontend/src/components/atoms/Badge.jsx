export default function Badge({children,tone='default'}){ return <span className={`uiBadge tone-${tone}`}>{children}</span>; }
