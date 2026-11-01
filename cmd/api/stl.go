package main

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"strconv"
	"strings"
)

var errInvalidSTL = errors.New("that file isn't a valid STL")

// stlModel is what parseSTL reads from a file.
type stlModel struct {
	Triangles int
	// Size is the bounding box, in the file's own units (taken to be mm).
	Size [3]float64
}

// parseSTL reads a binary or ASCII STL.
func parseSTL(data []byte) (stlModel, error) {
	// A binary STL is an 80-byte header, a triangle count, then 50 bytes per
	// triangle. Checking the length first matters: some exporters (SolidWorks)
	// start a binary header with "solid" too.
	if len(data) >= 84 {
		n := binary.LittleEndian.Uint32(data[80:84])
		if n > 0 && uint64(len(data)) == 84+50*uint64(n) {
			return parseBinarySTL(data, int(n))
		}
	}
	if bytes.HasPrefix(bytes.TrimLeft(data, " \t\r\n"), []byte("solid")) {
		return parseASCIISTL(data)
	}
	return stlModel{}, errInvalidSTL
}

// bounds tracks the bounding box of the vertices it is shown.
type bounds struct {
	min, max [3]float64
	seen     bool
}

func (b *bounds) add(v [3]float64) bool {
	for i, c := range v {
		if math.IsNaN(c) || math.IsInf(c, 0) {
			return false
		}
		if !b.seen || c < b.min[i] {
			b.min[i] = c
		}
		if !b.seen || c > b.max[i] {
			b.max[i] = c
		}
	}
	b.seen = true
	return true
}

func (b *bounds) size() [3]float64 {
	return [3]float64{b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]}
}

func parseBinarySTL(data []byte, n int) (stlModel, error) {
	var b bounds
	body := data[84:]
	for t := 0; t < n; t++ {
		// Each triangle: a 12-byte normal, three 12-byte vertices, 2 attribute bytes.
		tri := body[t*50+12 : t*50+48]
		for v := 0; v < 3; v++ {
			var p [3]float64
			for c := 0; c < 3; c++ {
				p[c] = float64(math.Float32frombits(binary.LittleEndian.Uint32(tri[v*12+c*4:])))
			}
			if !b.add(p) {
				return stlModel{}, errInvalidSTL
			}
		}
	}
	return stlModel{Triangles: n, Size: b.size()}, nil
}

func parseASCIISTL(data []byte) (stlModel, error) {
	var b bounds
	vertices := 0
	scanner := bufio.NewScanner(bytes.NewReader(data))
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) == 0 || fields[0] != "vertex" {
			continue
		}
		if len(fields) != 4 {
			return stlModel{}, errInvalidSTL
		}
		var p [3]float64
		for c := 0; c < 3; c++ {
			f, err := strconv.ParseFloat(fields[c+1], 64)
			if err != nil {
				return stlModel{}, errInvalidSTL
			}
			p[c] = f
		}
		if !b.add(p) {
			return stlModel{}, errInvalidSTL
		}
		vertices++
	}
	if err := scanner.Err(); err != nil || vertices == 0 || vertices%3 != 0 {
		return stlModel{}, errInvalidSTL
	}
	return stlModel{Triangles: vertices / 3, Size: b.size()}, nil
}
