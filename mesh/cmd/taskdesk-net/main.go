// taskdesk-net: the Taskdesk network for the desktop app (Mac, Windows, Linux). The app starts it as a child process:
//
//	taskdesk-net --control https://mesh.example.com --state <dir> --target taskdesk.mesh.internal:80 \
//	  --hostname <device> [--authkey-stdin]
//
// The join key (first start only) comes on stdin, never on the command line (ps shows it). Once the node is up it
// prints one JSON line on stdout: {"listen":"127.0.0.1:<port>","secret":"<hex>","ip":"100.x.y.z"}; the app then loads
// http://127.0.0.1:<port>/?taskdesk-net=<secret> (and sends the secret as the X-Taskdesk-Net header on its own calls).
// It runs until stdin closes or the process gets a signal, so it ends with the app.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/taskdeskdev/taskdesk/mesh/meshclient"
)

func main() {
	control := flag.String("control", "", "the server's mesh control URL (https)")
	state := flag.String("state", "", "folder for this node's keys")
	target := flag.String("target", "", "the Taskdesk server on the mesh, host:port")
	hostname := flag.String("hostname", "", "this device's name on the mesh")
	listen := flag.String("listen", "127.0.0.1:0", "local proxy address (loopback)")
	keyStdin := flag.Bool("authkey-stdin", false, "read the one-time join key from the first line of stdin")
	verbose := flag.Bool("v", false, "log the node's own messages to stderr")
	flag.Parse()

	in := bufio.NewReader(os.Stdin)
	key := ""
	if *keyStdin {
		line, err := in.ReadString('\n')
		if err != nil && err != io.EOF {
			log.Fatalf("reading the join key: %v", err)
		}
		key = strings.TrimSpace(line)
	}
	logf := func(string, ...any) {}
	if *verbose {
		logf = log.Printf
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// End with the app: stdin closes when the parent lets go or goes away. Watched from the start, also while the node
	// still comes up: a helper that kept connecting after its app quit held its port and node, and the app that
	// started again found the port taken and started yet again.
	go func() {
		io.Copy(io.Discard, in)
		stop()
	}()
	n, err := meshclient.Start(ctx, meshclient.Config{
		ControlURL: *control, AuthKey: key, StateDir: *state, Hostname: *hostname, Target: *target, Listen: *listen, Logf: logf,
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer n.Close()
	out, _ := json.Marshal(map[string]string{"listen": n.Addr, "secret": n.Secret, "ip": n.IP()})
	fmt.Println(string(out))
	<-ctx.Done()
}
