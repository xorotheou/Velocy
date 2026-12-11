export default function Button({children,type='button',variant='primary',...props}){ return <button type={type} className={`uiButton variant-${variant}`} {...props}>{children}</button>; }
