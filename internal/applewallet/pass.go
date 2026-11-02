package applewallet

import (
	"archive/zip"
	"bytes"
	"cmp"
	"crypto"
	"crypto/ecdsa"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/x509"
	"embed"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"image"
	"image/png"
	"maps"
	"path"
	"slices"
	"strings"
	"time"

	"go.mozilla.org/pkcs7"
)

// Black card around the acceptance ticket art, white text, softer labels.
const (
	defaultBackgroundColor = "rgb(0, 0, 0)"
	defaultForegroundColor = "rgb(255, 255, 255)"
	defaultLabelColor      = "rgb(190, 190, 190)"
)

// assets holds the acceptance ticket's art at Wallet's 1x/2x/3x sizes: the
// strip behind the name for the classic layout and the full-card artwork
// for the poster layout (Wallet blurs a background.png on old event tickets,
// so the poster art must not use that name). Both carry the Zero Day
// wordmark, so the pass ships no logo and the header row is left to the
// fields.
//
//go:embed assets/*.png
var assets embed.FS

type Config struct {
	PassTypeIdentifier string
	TeamIdentifier     string
	OrganizationName   string
	Description        string
	Certificate        []byte
	PrivateKey         []byte
	WWDRCertificate    []byte
	Icon               []byte
}

type Generator struct {
	config          Config
	certificate     *x509.Certificate
	privateKey      crypto.PrivateKey
	wwdrCertificate *x509.Certificate
	images          map[string][]byte
}

// Holder is what one hacker's pass shows: the acceptance ticket's details.
// Everything but UserID and Code is left off the pass when empty.
type Holder struct {
	UserID string
	Email  string
	// Code is the signed person-code link the QR encodes, which the check-in
	// scanners read.
	Code  string
	Name  string
	Group string
	// Date is the event dates as the ticket prints them ("November 15-16").
	Date string
	// Ticket is the ticket number, the same one the acceptance ticket shows.
	Ticket string
	// Venue is the short venue for the pass front; Destination the full one for
	// the back.
	Venue       string
	Destination string
}

type passField struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Value string `json:"value"`
}

type barcode struct {
	Format          string `json:"format"`
	Message         string `json:"message"`
	MessageEncoding string `json:"messageEncoding"`
	// AltText is drawn inside the barcode's white box, so the pass leaves it
	// empty and carries the email in a field instead.
	AltText string `json:"altText,omitempty"`
}

type passDefinition struct {
	FormatVersion      int    `json:"formatVersion"`
	PassTypeIdentifier string `json:"passTypeIdentifier"`
	SerialNumber       string `json:"serialNumber"`
	TeamIdentifier     string `json:"teamIdentifier"`
	OrganizationName   string `json:"organizationName"`
	Description        string `json:"description"`
	BackgroundColor    string `json:"backgroundColor"`
	ForegroundColor    string `json:"foregroundColor"`
	LabelColor         string `json:"labelColor"`
	SharingProhibited  bool   `json:"sharingProhibited"`
	// eventTicket is the classic layout, for iOS 26 and older: the only style
	// that draws strip.png unblurred behind the primary field.
	EventTicket struct {
		HeaderFields    []passField `json:"headerFields,omitempty"`
		PrimaryFields   []passField `json:"primaryFields"`
		SecondaryFields []passField `json:"secondaryFields,omitempty"`
		AuxiliaryFields []passField `json:"auxiliaryFields,omitempty"`
		BackFields      []passField `json:"backFields"`
	} `json:"eventTicket"`
	// posterGeneric is the iOS 27 poster layout: artwork.png edge to edge
	// with the QR and primary fields over it and a single footer field in a
	// frosted strip along the bottom. Older Wallets
	// ignore the key and render eventTicket.
	PosterGeneric struct {
		HeaderFields  []passField `json:"headerFields,omitempty"`
		PrimaryFields []passField `json:"primaryFields"`
		FooterFields  []passField `json:"footerFields,omitempty"`
		BackFields    []passField `json:"backFields"`
	} `json:"posterGeneric"`
	Barcode  barcode   `json:"barcode"`
	Barcodes []barcode `json:"barcodes"`
}

func New(config Config) (*Generator, error) {
	if strings.TrimSpace(config.PassTypeIdentifier) == "" {
		return nil, errors.New("pass type identifier is required")
	}
	if strings.TrimSpace(config.TeamIdentifier) == "" {
		return nil, errors.New("team identifier is required")
	}
	if strings.TrimSpace(config.OrganizationName) == "" {
		return nil, errors.New("organization name is required")
	}
	if strings.TrimSpace(config.Description) == "" {
		return nil, errors.New("description is required")
	}

	certificate, err := parseCertificate(config.Certificate)
	if err != nil {
		return nil, fmt.Errorf("parse pass certificate: %w", err)
	}

	privateKey, err := parsePrivateKey(config.PrivateKey)
	if err != nil {
		return nil, fmt.Errorf("parse pass private key: %w", err)
	}

	wwdrCertificate, err := parseCertificate(config.WWDRCertificate)
	if err != nil {
		return nil, fmt.Errorf("parse WWDR certificate: %w", err)
	}

	if err := validateKeyPair(certificate, privateKey); err != nil {
		return nil, err
	}

	if now := time.Now(); now.Before(certificate.NotBefore) || now.After(certificate.NotAfter) {
		return nil, fmt.Errorf("pass certificate is not valid at the current time")
	}

	images, err := makeIcons(config.Icon)
	if err != nil {
		return nil, fmt.Errorf("prepare pass icon: %w", err)
	}
	embedded, err := assets.ReadDir("assets")
	if err != nil {
		return nil, fmt.Errorf("read pass images: %w", err)
	}
	for _, entry := range embedded {
		contents, err := assets.ReadFile(path.Join("assets", entry.Name()))
		if err != nil {
			return nil, fmt.Errorf("read pass image %s: %w", entry.Name(), err)
		}
		images[entry.Name()] = contents
	}

	return &Generator{
		config:          config,
		certificate:     certificate,
		privateKey:      privateKey,
		wwdrCertificate: wwdrCertificate,
		images:          images,
	}, nil
}

// Generate builds a signed pass for holder.
func (g *Generator) Generate(holder Holder) ([]byte, error) {
	if strings.TrimSpace(holder.UserID) == "" {
		return nil, errors.New("user ID is required")
	}
	if strings.TrimSpace(holder.Code) == "" {
		return nil, errors.New("QR code is required")
	}

	passJSON, err := json.Marshal(g.passDefinition(holder))
	if err != nil {
		return nil, fmt.Errorf("marshal pass definition: %w", err)
	}

	files := map[string][]byte{
		"pass.json": passJSON,
	}
	for name, image := range g.images {
		files[name] = image
	}

	manifest := make(map[string]string, len(files))
	for name, contents := range files {
		hash := sha1.Sum(contents) // Apple Wallet's manifest format requires SHA-1.
		manifest[name] = hex.EncodeToString(hash[:])
	}

	manifestJSON, err := json.Marshal(manifest)
	if err != nil {
		return nil, fmt.Errorf("marshal pass manifest: %w", err)
	}

	signature, err := g.sign(manifestJSON)
	if err != nil {
		return nil, err
	}

	files["manifest.json"] = manifestJSON
	files["signature"] = signature

	var output bytes.Buffer
	archive := zip.NewWriter(&output)
	for _, name := range slices.Sorted(maps.Keys(files)) {
		entry, err := archive.Create(name)
		if err != nil {
			return nil, fmt.Errorf("create pass archive entry %q: %w", name, err)
		}
		if _, err := entry.Write(files[name]); err != nil {
			return nil, fmt.Errorf("write pass archive entry %q: %w", name, err)
		}
	}
	if err := archive.Close(); err != nil {
		return nil, fmt.Errorf("finish pass archive: %w", err)
	}

	return output.Bytes(), nil
}

func (g *Generator) passDefinition(holder Holder) passDefinition {
	code := barcode{
		Format:          "PKBarcodeFormatQR",
		Message:         holder.Code,
		MessageEncoding: "iso-8859-1",
	}

	pass := passDefinition{
		FormatVersion:      1,
		PassTypeIdentifier: g.config.PassTypeIdentifier,
		SerialNumber:       holder.UserID,
		TeamIdentifier:     g.config.TeamIdentifier,
		OrganizationName:   g.config.OrganizationName,
		Description:        g.config.Description,
		BackgroundColor:    defaultBackgroundColor,
		ForegroundColor:    defaultForegroundColor,
		LabelColor:         defaultLabelColor,
		SharingProhibited:  true,
		Barcode:            code,
		Barcodes:           []barcode{code},
	}

	ticket := &pass.EventTicket
	// Header fields stay visible while the pass sits collapsed in the Wallet
	// stack, so the meal group reads at a glance in the food line.
	if holder.Group != "" {
		ticket.HeaderFields = []passField{{Key: "group", Label: "Group", Value: holder.Group}}
	}
	ticket.PrimaryFields = []passField{{
		Key:   "name",
		Label: "Admitted hacker",
		Value: cmp.Or(holder.Name, "Hacker"),
	}}
	// With a strip image Wallet lays secondary and auxiliary fields out on one
	// row, so the ticket's Date / Ticket / Destination line shares it.
	if holder.Date != "" {
		ticket.SecondaryFields = append(ticket.SecondaryFields,
			passField{Key: "date", Label: "Date", Value: holder.Date})
	}
	if holder.Ticket != "" {
		ticket.SecondaryFields = append(ticket.SecondaryFields,
			passField{Key: "ticket", Label: "Ticket", Value: "No. " + holder.Ticket})
	}
	if holder.Venue != "" {
		ticket.AuxiliaryFields = []passField{{Key: "venue", Label: "Destination", Value: holder.Venue}}
	}
	if holder.Destination != "" {
		ticket.BackFields = append(ticket.BackFields,
			passField{Key: "destination", Label: "Destination", Value: holder.Destination})
	}
	if holder.Email != "" {
		ticket.BackFields = append(ticket.BackFields,
			passField{Key: "email", Label: "Email", Value: holder.Email})
	}
	ticket.BackFields = append(ticket.BackFields, passField{
		Key:   "instructions",
		Label: "How to use",
		Value: "Show this pass at check-in, meals, and events.",
	})

	// The poster face has no secondary or auxiliary rows and leaves the header
	// row empty, since the wordmark is baked into the top of the art. The
	// group sits next to the name on the primary row, the ticket number takes
	// the footer, and the art carries the ADMIT ONE stub, so the date and
	// venue move to the back.
	poster := &pass.PosterGeneric
	poster.PrimaryFields = ticket.PrimaryFields
	if holder.Group != "" {
		poster.PrimaryFields = append(poster.PrimaryFields,
			passField{Key: "group", Label: "Group", Value: holder.Group})
	}
	if holder.Ticket != "" {
		poster.FooterFields = append(poster.FooterFields,
			passField{Key: "ticket", Label: "Ticket", Value: "No. " + holder.Ticket})
	}
	if holder.Email != "" {
		poster.FooterFields = append(poster.FooterFields,
			passField{Key: "email", Label: "Email", Value: holder.Email})
	}
	if holder.Date != "" {
		poster.BackFields = []passField{{Key: "date", Label: "Date", Value: holder.Date}}
	}
	poster.BackFields = append(poster.BackFields, ticket.BackFields...)

	return pass
}

func (g *Generator) sign(manifest []byte) ([]byte, error) {
	signedData, err := pkcs7.NewSignedData(manifest)
	if err != nil {
		return nil, fmt.Errorf("initialize pass signature: %w", err)
	}
	if err := signedData.AddSignerChain(
		g.certificate,
		g.privateKey,
		[]*x509.Certificate{g.wwdrCertificate},
		pkcs7.SignerInfoConfig{},
	); err != nil {
		return nil, fmt.Errorf("sign pass manifest: %w", err)
	}
	signedData.Detach()

	signature, err := signedData.Finish()
	if err != nil {
		return nil, fmt.Errorf("finish pass signature: %w", err)
	}
	return signature, nil
}

func parseCertificate(value []byte) (*x509.Certificate, error) {
	if len(value) == 0 {
		return nil, errors.New("certificate is empty")
	}

	if block, _ := pem.Decode(value); block != nil {
		value = block.Bytes
	}
	return x509.ParseCertificate(value)
}

func parsePrivateKey(value []byte) (crypto.PrivateKey, error) {
	if len(value) == 0 {
		return nil, errors.New("private key is empty")
	}

	if block, _ := pem.Decode(value); block != nil {
		if _, ok := block.Headers["DEK-Info"]; ok {
			return nil, errors.New("encrypted PEM private keys are not supported")
		}
		value = block.Bytes
	}

	if key, err := x509.ParsePKCS8PrivateKey(value); err == nil {
		return key, nil
	}
	if key, err := x509.ParsePKCS1PrivateKey(value); err == nil {
		return key, nil
	}
	if key, err := x509.ParseECPrivateKey(value); err == nil {
		return key, nil
	}

	return nil, errors.New("private key must be PKCS#8, PKCS#1, or EC")
}

func validateKeyPair(certificate *x509.Certificate, privateKey crypto.PrivateKey) error {
	var publicKey crypto.PublicKey
	switch key := privateKey.(type) {
	case *rsa.PrivateKey:
		publicKey = &key.PublicKey
	case *ecdsa.PrivateKey:
		publicKey = &key.PublicKey
	default:
		return fmt.Errorf("unsupported private key type %T", privateKey)
	}

	certificatePublicKey, err := x509.MarshalPKIXPublicKey(certificate.PublicKey)
	if err != nil {
		return fmt.Errorf("marshal certificate public key: %w", err)
	}
	privatePublicKey, err := x509.MarshalPKIXPublicKey(publicKey)
	if err != nil {
		return fmt.Errorf("marshal private key public key: %w", err)
	}
	if !bytes.Equal(certificatePublicKey, privatePublicKey) {
		return errors.New("pass certificate and private key do not match")
	}

	return nil
}

func makeIcons(source []byte) (map[string][]byte, error) {
	if len(source) == 0 {
		return nil, errors.New("icon is empty")
	}

	decoded, _, err := image.Decode(bytes.NewReader(source))
	if err != nil {
		return nil, err
	}

	icons := make(map[string][]byte, 3)
	for name, size := range map[string]int{
		"icon.png":    29,
		"icon@2x.png": 58,
		"icon@3x.png": 87,
	} {
		resized := image.NewNRGBA(image.Rect(0, 0, size, size))
		bounds := decoded.Bounds()
		for y := 0; y < size; y++ {
			for x := 0; x < size; x++ {
				sourceX := bounds.Min.X + x*bounds.Dx()/size
				sourceY := bounds.Min.Y + y*bounds.Dy()/size
				resized.Set(x, y, decoded.At(sourceX, sourceY))
			}
		}

		var encoded bytes.Buffer
		if err := png.Encode(&encoded, resized); err != nil {
			return nil, err
		}
		icons[name] = encoded.Bytes()
	}

	return icons, nil
}
