export default function FavoriteRow({label,meta,onSelect}){ return <button type="button" className="favoriteRow" onClick={onSelect}><div>{label}</div><small>{meta}</small></button>; }
