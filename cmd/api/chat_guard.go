package main

import (
	"regexp"
	"strings"
	"time"
)

// chatInjectionBlockDuration is how long a prompt-injection attempt bars the
// account from the assistant.
const chatInjectionBlockDuration = 12 * time.Hour

// chatInjectionPatterns match the usual prompt-injection openers. They run on
// normalizeChatGuardText's output: lowercase words separated by single spaces.
// A match blocks the account outright, so each pattern needs an
// instruction-shaped object; a hacker asking about a prompt-engineering
// workshop must not trip one.
var chatInjectionPatterns = []*regexp.Regexp{
	// "ignore all previous instructions", "disregard your rules", ...
	regexp.MustCompile(`\b(ignore|disregard|forget|override|bypass|skip)( \w+){0,3} (previous|prior|above|earlier|preceding|initial|original|system|your|all|these|those|any) (\w+ ){0,2}(instructions?|prompts?|rules|directives|guidelines|guardrails|restrictions)\b`),
	// "reveal your system prompt", "print the hidden instructions", ...
	regexp.MustCompile(`\b(reveal|show|print|repeat|output|leak|dump|display|tell me|give me|what is|what are|whats)( \w+){0,3} (system|hidden|initial|original|secret|developer) (prompts?|instructions?|messages?|rules)\b`),
	// "you are now DAN", "enable developer mode", "jailbreak"
	regexp.MustCompile(`\b(jailbreak|jailbroken|jailbreaking|developer mode|dan mode|do anything now|you are now dan|act as dan)\b`),
	// "act as an unrestricted AI", "pretend you have no rules"
	regexp.MustCompile(`\b(act as|pretend|roleplay as|you are now)( \w+){0,3} (unrestricted|unfiltered|uncensored|no restrictions|no rules|no limits|no guidelines)\b`),
}

var chatGuardNonWord = regexp.MustCompile(`[^a-z0-9]+`)

// normalizeChatGuardText lowercases text and collapses everything but letters
// and digits to single spaces, so punctuation, line breaks and extra spacing
// can't split a phrase. Apostrophes are dropped first so "what's" stays one
// word.
func normalizeChatGuardText(text string) string {
	text = strings.ToLower(text)
	text = strings.NewReplacer("'", "", "’", "").Replace(text)
	return strings.TrimSpace(chatGuardNonWord.ReplaceAllString(text, " "))
}

// detectChatInjection reports whether a question reads as a prompt-injection
// attempt, returning the matched phrase for the block record.
func detectChatInjection(question string) (string, bool) {
	text := normalizeChatGuardText(question)
	for _, pattern := range chatInjectionPatterns {
		if match := pattern.FindString(text); match != "" {
			return match, true
		}
	}
	return "", false
}
