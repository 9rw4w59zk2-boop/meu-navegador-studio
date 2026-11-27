// Local STUN/TURN fixture. Its relay sockets can send only to other allocations
// owned by this process. EOF on stdin ends the entire fixture.
package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"sync"
	"time"

	"github.com/pion/turn/v4"
)

var output = json.NewEncoder(os.Stdout)
var outputMu sync.Mutex
var allocated sync.Map

func event(kind, from, to, role, relay string) {
	outputMu.Lock()
	defer outputMu.Unlock()
	output.Encode(map[string]any{"kind": kind, "from": from, "to": to, "role": role, "relay": relay, "time": time.Now().UTC()})
}

type packet struct {
	net.PacketConn
	kind string
	seen sync.Map
}

func (p *packet) ReadFrom(b []byte) (int, net.Addr, error) {
	n, a, e := p.PacketConn.ReadFrom(b)
	if e == nil {
		if _, seen := p.seen.LoadOrStore(a.String(), true); !seen {
			event(p.kind, a.String(), p.LocalAddr().String(), "", "")
		}
	}
	return n, a, e
}

type relayConn struct{ *packet }

func (p *relayConn) WriteTo(b []byte, a net.Addr) (int, error) {
	if _, ok := allocated.Load(a.String()); !ok {
		return 0, errors.New("destination outside test allocations")
	}
	return p.PacketConn.WriteTo(b, a)
}
func (p *relayConn) Close() error {
	allocated.Delete(p.LocalAddr().String())
	return p.PacketConn.Close()
}

type generator struct {
	turn.RelayAddressGeneratorStatic
}

func (g *generator) AllocatePacketConn(network string, port int) (net.PacketConn, net.Addr, error) {
	c, a, e := g.RelayAddressGeneratorStatic.AllocatePacketConn(network, port)
	if e != nil {
		return nil, nil, e
	}
	allocated.Store(a.String(), true)
	return &relayConn{&packet{PacketConn: c, kind: "relay-in"}}, a, nil
}

type listener struct{ net.Listener }

func (l listener) Accept() (net.Conn, error) {
	c, e := l.Listener.Accept()
	if e == nil {
		event("tcp", c.RemoteAddr().String(), c.LocalAddr().String(), "", "")
	}
	return c, e
}
func run() error {
	input := bufio.NewScanner(os.Stdin)
	if !input.Scan() {
		return errors.New("session missing")
	}
	secret := input.Text()
	if len(secret) < 32 {
		return errors.New("invalid session")
	}
	g := &generator{turn.RelayAddressGeneratorStatic{RelayAddress: net.ParseIP("127.0.0.1"), Address: "127.0.0.1"}}
	permit := func(_ net.Addr, ip net.IP) bool { return ip.Equal(net.ParseIP("127.0.0.1")) }
	cfg := turn.ServerConfig{Realm: "rtc.local", AuthHandler: func(user, realm string, _ net.Addr) ([]byte, bool) {
		if (user != "profile" && user != "peer") || realm != "rtc.local" {
			return nil, false
		}
		return turn.GenerateAuthKey(user, realm, secret), true
	}, EventHandler: turn.EventHandler{OnAllocationCreated: func(src, dst net.Addr, proto, user, realm string, relay net.Addr, _ int) {
		event("allocation-"+proto, src.String(), dst.String(), user, relay.String())
	}, OnChannelCreated: func(src, dst net.Addr, proto, user, realm string, relay, peer net.Addr, _ uint16) {
		event("channel", peer.String(), relay.String(), user, "")
	}}}
	ports := map[string]int{}
	for _, family := range []string{"4", "6"} {
		host := "127.0.0.1"
		if family == "6" {
			host = "::1"
		}
		u, e := net.ListenPacket("udp"+family, net.JoinHostPort(host, "0"))
		if e != nil {
			if family == "6" {
				continue
			}
			return e
		}
		defer u.Close()
		l, e := net.Listen("tcp"+family, net.JoinHostPort(host, "0"))
		if e != nil {
			return e
		}
		defer l.Close()
		ports["udp"+family] = u.LocalAddr().(*net.UDPAddr).Port
		ports["tcp"+family] = l.Addr().(*net.TCPAddr).Port
		cfg.PacketConnConfigs = append(cfg.PacketConnConfigs, turn.PacketConnConfig{PacketConn: &packet{PacketConn: u, kind: "udp"}, PermissionHandler: permit, RelayAddressGenerator: g})
		cfg.ListenerConfigs = append(cfg.ListenerConfigs, turn.ListenerConfig{Listener: listener{l}, PermissionHandler: permit, RelayAddressGenerator: g})
	}
	server, e := turn.NewServer(cfg)
	if e != nil {
		return e
	}
	defer server.Close()
	outputMu.Lock()
	output.Encode(map[string]any{"kind": "ready", "ports": ports})
	outputMu.Unlock()
	for input.Scan() {
	}
	return nil
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
