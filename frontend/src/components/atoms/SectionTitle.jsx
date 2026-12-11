export default function SectionTitle({title,subtitle}){ return <header className="sectionTitle"><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</header>; }
