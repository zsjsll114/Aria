use std::io;
use std::net::{SocketAddr, TcpListener};
use std::sync::OnceLock;

// All WebViews and the owned server must keep the same origin across sidecar restarts.
static PORT: OnceLock<u16> = OnceLock::new();
const DEFAULT: u16 = 8001;

pub fn server_port() -> u16 {
    PORT.get().copied().unwrap_or(DEFAULT)
}

pub fn server_addr() -> SocketAddr {
    ([127, 0, 0, 1], server_port()).into()
}

fn choose(preferred: u16) -> io::Result<u16> {
    for port in preferred..=preferred.saturating_add(99) {
        // localhost may resolve to IPv6 first, even though Python serves IPv4.
        if TcpListener::bind(("127.0.0.1", port)).is_err() {
            continue;
        }
        if let Err(e) = TcpListener::bind(("::1", port)) {
            if !matches!(
                e.kind(),
                io::ErrorKind::AddrNotAvailable | io::ErrorKind::Unsupported
            ) && !matches!(e.raw_os_error(), Some(10047 | 97))
            {
                continue;
            }
        }
        return Ok(port);
    }
    Err(io::Error::new(
        io::ErrorKind::AddrInUse,
        "no free Aria port",
    ))
}

fn preferred_port(value: Option<&str>) -> u16 {
    value.and_then(|v| v.trim().parse::<u16>().ok())
        .filter(|&p| p >= 1024)
        .unwrap_or(DEFAULT)
}

// Called under the server slot mutex. Python's exclusive bind closes the race.
pub fn select_once() -> io::Result<()> {
    if PORT.get().is_none() {
        let preferred = preferred_port(std::env::var("ARIA_PORT").ok().as_deref());
        let _ = PORT.set(choose(preferred)?);
    }
    Ok(())
}

#[cfg(debug_assertions)]
pub fn report(path: &std::path::Path, port: u16) -> io::Result<()> {
    use std::io::Write;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    writeln!(file, "{} {}", std::process::id(), port)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_the_launch_preference() {
        for value in [None, Some(""), Some("80"), Some("65536"), Some("bad")] {
            assert_eq!(preferred_port(value), DEFAULT);
        }
        assert_eq!(preferred_port(Some(" 19191 ")), 19191);
    }

    #[test]
    fn leaves_an_existing_listener_alone() {
        let existing = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = existing.local_addr().unwrap().port();
        if port > u16::MAX - 99 {
            return; // not enough room to assert a free successor
        }
        let selected = choose(port).unwrap();
        assert!(selected > port && selected - port <= 99);
        existing.set_nonblocking(true).unwrap();
        assert_eq!(
            existing.accept().unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
    }

    #[test]
    fn custom_port_is_preferred() {
        let port = choose(19191).unwrap();
        assert_eq!(choose(port).unwrap(), port);
    }
}
