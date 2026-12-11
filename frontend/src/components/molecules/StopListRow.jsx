export default function StopListRow({stop,onOpen}){ return <button type="button" className="stopListRow" onClick={onOpen}><strong>{stop.stop_name}</strong><span>{stop.stop_id}</span></button>; }
