package main

import (
	"encoding/binary"
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// binarySTLFile builds a binary STL from triangles, with header as its first bytes.
func binarySTLFile(header string, tris ...[3][3]float32) []byte {
	data := make([]byte, 84+50*len(tris))
	copy(data, header)
	binary.LittleEndian.PutUint32(data[80:], uint32(len(tris)))
	for t, tri := range tris {
		for v, vert := range tri {
			for c, f := range vert {
				binary.LittleEndian.PutUint32(data[84+t*50+12+v*12+c*4:], math.Float32bits(f))
			}
		}
	}
	return data
}

func TestParseSTL(t *testing.T) {
	tri := [3][3]float32{{0, 0, 0}, {20, 0, 0}, {0, 10, 5}}
	moved := [3][3]float32{{-5, 0, 0}, {0, 3, 0}, {0, 0, 1}}

	t.Run("binary", func(t *testing.T) {
		m, err := parseSTL(binarySTLFile("", tri, moved))
		require.NoError(t, err)
		assert.Equal(t, 2, m.Triangles)
		assert.Equal(t, [3]float64{25, 10, 5}, m.Size)
	})

	t.Run("binary with a solid header", func(t *testing.T) {
		m, err := parseSTL(binarySTLFile("solid part exported by SolidWorks", tri))
		require.NoError(t, err)
		assert.Equal(t, 1, m.Triangles)
		assert.Equal(t, [3]float64{20, 10, 5}, m.Size)
	})

	t.Run("ascii", func(t *testing.T) {
		data := []byte(`solid cube
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 12.5 0 0
      vertex 0 4 2.5e1
    endloop
  endfacet
endsolid cube
`)
		m, err := parseSTL(data)
		require.NoError(t, err)
		assert.Equal(t, 1, m.Triangles)
		assert.Equal(t, [3]float64{12.5, 4, 25}, m.Size)
	})

	bad := map[string][]byte{
		"empty":             {},
		"garbage":           []byte("PK\x03\x04 this is a zip"),
		"truncated binary":  binarySTLFile("", tri, tri)[:120],
		"ascii no vertices": []byte("solid nothing\nendsolid nothing\n"),
		"ascii bad number":  []byte("solid x\nvertex 1 two 3\nvertex 1 2 3\nvertex 1 2 3\nendsolid x\n"),
		"ascii partial":     []byte("solid x\nvertex 1 2 3\nendsolid x\n"),
		"binary nan":        binarySTLFile("", [3][3]float32{{float32(math.NaN()), 0, 0}, {1, 1, 1}, {2, 2, 2}}),
	}
	for name, data := range bad {
		t.Run(name, func(t *testing.T) {
			_, err := parseSTL(data)
			assert.ErrorIs(t, err, errInvalidSTL)
		})
	}
}
