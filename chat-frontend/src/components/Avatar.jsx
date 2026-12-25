export default function Avatar({ name = '?', online = false }) {
  const hue = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 360;
  return (
    <div className="avatar" style={{ background: `hsl(${hue} 40% 38%)` }}>
      {name.slice(0, 2).toUpperCase()}
      {online && <span className="dot" />}
    </div>
  );
}
