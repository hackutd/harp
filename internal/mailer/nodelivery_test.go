package mailer

import (
	"reflect"
	"strings"
	"testing"
)

// A MockClient with no expectations panics on any call that reaches it, so
// this also fails when a Send method added to Client later is not overridden.
func TestWithoutDeliveryNeverSends(t *testing.T) {
	client := reflect.ValueOf(WithoutDelivery(&MockClient{}))
	typ := client.Type()

	sends := 0
	for i := 0; i < typ.NumMethod(); i++ {
		method := typ.Method(i)
		if !strings.HasPrefix(method.Name, "Send") {
			continue
		}
		sends++

		args := make([]reflect.Value, 0, method.Type.NumIn()-1)
		for j := 1; j < method.Type.NumIn(); j++ {
			args = append(args, reflect.Zero(method.Type.In(j)))
		}
		out := client.Method(i).Call(args)
		if err, _ := out[0].Interface().(error); err != nil {
			t.Errorf("%s: %v", method.Name, err)
		}
	}
	if sends == 0 {
		t.Fatal("no Send methods found")
	}
}
