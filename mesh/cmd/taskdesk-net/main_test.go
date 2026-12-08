package main

import (
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

// The app lets go of the helper by closing its stdin, also while the node still comes up (a join, a server that does
// not answer). A helper that kept connecting held its port and node, and the app that started again took another
// port and started yet again.
func TestEndsWhenStdinClosesWhileConnecting(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "taskdesk-net")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("build: %v\n%s", err, out)
	}
	// A control server that never answers: the node keeps trying to come up.
	cmd := exec.Command(bin, "--control", "https://127.0.0.1:9", "--state", filepath.Join(dir, "state"), "--target", "taskdesk.mesh.internal:80", "--hostname", "test", "--listen", "127.0.0.1:0")
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	time.Sleep(time.Second)
	select {
	case err := <-done:
		t.Fatalf("ended before stdin closed: %v", err)
	default:
	}
	stdin.Close()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		cmd.Process.Kill()
		t.Fatal("still running 10 s after stdin closed")
	}
}
